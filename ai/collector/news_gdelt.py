"""GDELT GKG 2.1 15분 폴링 수집기 (T024, FR-001·003, research R8).

GDELT는 15분마다 새 GKG(Global Knowledge Graph) 파일을 게시한다. 마지막으로 처리한
파일명을 오프셋으로 남겨두면, 폴링을 한 번 놓쳐도 다음 폴링이 마스터 목록에서 그 사이
파일들을 자동으로 회수한다(FR-027 엣지 — 누락분 자동 회수).

주제 태그 1차 거름 + 도메인 블랙리스트(FR-003, `ai/filters/gdelt_domain_blacklist.txt`)를
통과한 레코드만 `ingest.news`로 발행한다. 개체명 오염 제외(DP-23)는 여기서 하지 않는다 —
그건 파티션 전체를 봐야 하는 ai-batch의 일이다(FR-006). 이 파일은 **원본 entities를
그대로** 실어 보낸다.
"""

import argparse
import csv
import html
import io
import json
import re
import time
import urllib.request
import zipfile
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

from batch.relevance import classify
from common import metrics
from common.dictionaries import load_dictionaries
from common.kafka import INGEST_NEWS, make_producer, produce_json

MASTER_FILE_LIST = "http://data.gdeltproject.org/gdeltv2/masterfilelist.txt"
POLL_INTERVAL_SECONDS = 15 * 60

# GKG의 V2GCAM·Extras 컬럼은 csv 모듈 기본 필드 한도(131,072자)를 넘는다. 올려두지
# 않으면 실제 파일 첫 행에서 `_csv.Error: field larger than field limit`로 죽는다
# (2026-09-01 실데이터에서 확인 — 이 줄이 없으면 수집이 0건이다).
csv.field_size_limit(10_000_000)

# 경제 뉴스 1차 거름 — V1Themes를 **태그 단위**로 본다(부분 문자열 아님).
#
# 이전 값 {"ECON_","BUS_","TAX_","TRADE","MARKET"}은 사실상 필터가 아니었다.
# 2026-09-01 하루치(16슬롯 × 2스트림, 59,826행) 실측:
#   - `TAX_`는 세금이 아니라 GDELT의 **taxonomy** 접두사다 —
#     TAX_FNCACT_PRESIDENT · TAX_FNCACT_POLICE · TAX_WORLDMAMMALS_HUMAN.
#     이 하나로 84.2%가 통과했다(=거름망이 아니었다).
#   - `BUS_`·`TRADE`·`MARKET`은 GDELT 태그로 존재하지 않아 0건 매칭이었다.
# 대안 실측(직접 경로 라벨 수 기준):
#   ECON_ 만          17.6% 통과 · 라벨   459건
#   아래 집합         33.0% 통과 · 라벨   686건  ← 채택(절대 라벨 수가 크다)
# 사전 6종(contracts/dictionaries.md)과 다른 층위라 ai/filters/에 파일로 빼지 않는다.
ECONOMIC_THEME_PREFIXES = (
    "ECON_", "EPU_ECONOMY", "WB_1721_ECONOMIC", "SANCTIONS",
    "ENV_OIL", "ENV_GAS", "ENV_SOLAR", "ENV_WINDPOWER",
    "MANUFACTURING", "TRIAL_ANTITRUST",
)
ECONOMIC_THEME_TAGS = frozenset({"TRADE", "MARKET", "BUSINESS", "MANUFACTURING", "ENERGY"})

_PAGE_TITLE_RE = re.compile(r"<PAGE_TITLE>(.*?)</PAGE_TITLE>", re.S)
_SRCLC_RE = re.compile(r"srclc:(\w+)")

# GKG V1Locations의 국가 코드는 **FIPS 10-4**다(ISO 아님). 헷갈리는 지점:
# FIPS `CH`는 중국이고 스위스가 아니며, 한국은 `KR`이 아니라 `KS`다(`KN`은 북한).
# 2026-09-01 한 슬롯 실측: 위치가 있는 행 81.6%, US 336 · CH 23 · JA 9 · GM 6 · KS 4.
_FIPS_TO_COUNTRY = {"KS": "kr", "US": "us", "CH": "cn", "JA": "jp", "GM": "de"}
# 매체 국적 판정 2순위 — 우리 5개국 도메인. 그 밖의 국가 TLD는 "us 아님"만 알려준다.
_TLD_TO_COUNTRY = {".kr": "kr", ".cn": "cn", ".jp": "jp", ".de": "de"}
_FOREIGN_TLD = re.compile(
    r"\.(uk|au|in|ru|br|fr|es|it|mx|ca|za|ng|ph|id|ie|nz|se|no|fi|pl|tr|gr|nl|be|ch|at)$"
)
# GDELT 번역 스트림의 3자리 언어 코드 → 우리가 쓰는 2자리. 목록 밖 언어도 그대로 흘리고
# (lang은 NULL이 아니어야 한다 — ETL이 그걸로 거른다) 국가 판정은 하지 않는다.
_LANG3_TO_2 = {"kor": "ko", "zho": "zh", "jpn": "ja", "deu": "de", "spa": "es",
               "ita": "it", "rus": "ru", "fra": "fr", "por": "pt", "tur": "tr"}

LOG = metrics.setup_logging("collector-gdelt")


def _load_blacklist(path: Path) -> set[str]:
    if not path.exists():
        return set()
    lines = path.read_text(encoding="utf-8").splitlines()
    return {ln.strip().lower() for ln in lines if ln.strip() and not ln.startswith("#")}


def _read_offset(path: Path) -> str | None:
    return path.read_text(encoding="utf-8").strip() if path.exists() else None


def _write_offset(path: Path, filename: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(filename, encoding="utf-8")


def list_new_gkg_files(master_list_text: str, last_offset: str | None) -> list[str]:
    """마스터 목록에서 `.gkg.csv.zip` 항목만, 마지막 처리분 이후만, 오름차순으로.

    GDELT 마스터 목록은 시간순으로 누적되므로 파일명 문자열 비교로 순서가 보존된다.
    """
    urls = [
        line.split(" ")[-1].strip()
        for line in master_list_text.splitlines()
        if ".gkg.csv.zip" in line
    ]
    urls.sort()
    if last_offset is None:
        return urls[-1:]  # 최초 실행 — 최신 1개부터(과거 전량은 백필의 일)
    return [u for u in urls if u > last_offset]


def passes_filter(themes: str, domain: str, blacklist: set[str]) -> bool:
    """도메인 블랙리스트(FR-003) + 경제 태그 보유 여부.

    `themes`는 V1Themes 원문(`;` 구분). **태그 단위로 쪼개서** 본다 — 부분 문자열로
    보면 `TAX_`가 taxonomy 태그 전체를 통과시킨다(ECONOMIC_THEME_PREFIXES 주석).
    """
    if domain.lower() in blacklist:
        return False
    tags = {t.split(",")[0] for t in themes.split(";") if t}
    return any(
        tag.startswith(ECONOMIC_THEME_PREFIXES) or tag in ECONOMIC_THEME_TAGS
        for tag in tags
    )


def parse_region(v1_locations: str) -> str | None:
    """V1Locations를 등장 순서로 훑어 **처음 나오는 우리 5개국**. 기사가 다루는
    지역이다(T064 2순위). 형식: `type#fullname#countrycode#adm1#lat#long#featureid`.

    예전에는 **첫 위치 하나만** 봤다. GDELT가 본문 등장 순서로 실으므로 뒤쪽은 배경
    언급인 경우가 많다는 것이 근거였고, 그 판단 자체는 지금도 맞다. 문제는 첫 위치가
    5개국 밖일 때 **판정을 포기하고 3순위(매체 국적)로 내려간다**는 것이었다.

    2026-09-10 실측(GKG 16파일, 게이트 통과 380건, S15P21E103-206):

        첫 위치로 이미 판정          189   49.7%
        판정 실패                    191   50.3%
          └ 뒤쪽에 5개국이 있다        73   19.2%   ← 여기를 살린다
          └ 전부 5개국 밖              78   20.5%
          └ 위치 자체가 없다           40   10.5%

    **비교 대상은 "정확한 답"이 아니라 "매체 국적"이다.** 지금 이 73건은 기사가 일본을
    말하고 있는데도 그 매체의 도메인이 `.com`이라는 이유로 미국으로 간다. 배경 언급이라
    해도 **기사가 그 나라를 언급했다는 사실이 매체의 TLD보다 낫다.**

    이득이 굶주린 파티션으로 간다는 것도 확인했다 — 살아난 73건은 us 35 · cn 18 ·
    jp 12 · kr 6 · de 2다. ①(종목 시장)이 48종목의 KR·US뿐이라 cn·jp·de를 구조적으로
    만들지 못하므로, 그 셋을 채우는 경로는 여기뿐이다.
    """
    if not v1_locations:
        return None
    for field in v1_locations.split(";"):
        parts = field.split("#")
        if len(parts) >= 3:
            country = _FIPS_TO_COUNTRY.get(parts[2])
            if country:
                return country
    return None


def parse_source_country(domain: str, lang: str) -> str | None:
    """매체의 국적(T064 3순위). 원문 언어 → 도메인 TLD 순.

    영어권은 TLD로 나라를 못 가른다(`.com`은 어디든 쓴다). 알려진 외국 TLD가 아니면
    미국으로 본다 — 거친 규칙이고, 정확도가 필요해지면 매체 목록을 만들어야 한다.
    """
    lang_country = {"ko": "kr", "zh": "cn", "ja": "jp", "de": "de"}.get(lang)
    if lang_country:
        return lang_country
    host = domain.lower()
    for tld, country in _TLD_TO_COUNTRY.items():
        if host.endswith(tld):
            return country
    if lang != "en":
        return None  # 우리가 안 보는 언어권
    return None if _FOREIGN_TLD.search(host) else "us"


def parse_gkg_row(row: list[str]) -> dict | None:
    """GKG 2.1 TSV 한 행 → `ingest.news` 레코드.

    컬럼 인덱스(0-기준, GKG 2.1은 27열 고정):
      1=V2.1DATE · 3=SourceCommonName · 4=DocumentIdentifier · 7=V1Themes
      11=V1Persons · 13=V1Organizations · 15=V1.5Tone
      25=V2.1TranslationInfo · 26=V2ExtrasXML

    RSS 수집기(collector.news_rss.parse_entry)와 **같은 키 집합**을 낸다. ETL이
    `lang IS NOT NULL`로 거르고 `published_at`으로 거래일을 귀속하므로, 이 중 하나만
    빠져도 GDELT 기사는 전부 유실된다(jobs/etl_news.py).

    GKG는 본문·요약을 주지 않는다 — `summary`는 항상 빈 문자열이다. 제목은 Extras의
    `<PAGE_TITLE>`에 있고(실측 99.6%) HTML 엔티티로 인코딩돼 있어 반드시 디코딩해야
    한다: `&#xC0BC;&#xC131;`을 그대로 두면 한국어 별칭이 하나도 안 걸린다.
    """
    if len(row) < 27:
        return None
    domain, url, themes = row[3], row[4], row[7]
    persons = [p for p in row[11].split(";") if p]
    orgs = [o.split(",")[0] for o in row[13].split(";") if o]

    tone_field = row[15].split(",")[0] if row[15] else ""
    try:
        tone = float(tone_field)
    except ValueError:
        tone = None

    title_match = _PAGE_TITLE_RE.search(row[26])
    # 이중 디코딩 — GDELT가 `&amp;#xC0BC;`처럼 한 번 더 감싼 행이 있다
    title = html.unescape(html.unescape(title_match.group(1).strip())) if title_match else ""

    srclc = _SRCLC_RE.search(row[25])
    lang = _LANG3_TO_2.get(srclc.group(1), srclc.group(1)) if srclc else "en"

    try:
        published_at = datetime.strptime(row[1], "%Y%m%d%H%M%S").replace(
            tzinfo=UTC
        ).isoformat()
    except ValueError:
        return None  # DATE 없는 행은 거래일 귀속이 불가능하다

    return {
        "url": url,
        "title": title,
        "summary": "",  # GKG는 본문을 주지 않는다
        "source": domain,
        "source_country": parse_source_country(domain, lang),
        "published_at": published_at,
        "lang": lang,
        "tone": tone,
        "entities": sorted({*persons, *orgs}),
        "ingest_source": "gdelt",
        # 아래 둘은 판정 입력이라 ETL select에는 없다 (themes=경제 필터, region=국가 2순위)
        "themes": themes,
        "region": parse_region(row[9]),
    }


def poll_once(
    offset_path: Path,
    blacklist_path: Path,
    dry_run: bool = False,
    dictionaries_dir: str = "dictionaries",
) -> int:
    """한 번 폴링 — 새 GKG 파일들을 처리해 발행한 레코드 수를 반환.

    2단 거름이다: 경제 테마·도메인(FR-003) → 관련성 게이트(T048 결정 A). 사전은
    폴링마다 다시 읽는다 — 사람이 별칭을 추가하면 다음 주기에 반영되게 하려는 것이고,
    잘못된 사전은 여기서 예외로 터져 이전 주기 상태를 유지한다(offset 불변).
    """
    blacklist = _load_blacklist(blacklist_path)
    dicts = load_dictionaries(dictionaries_dir)
    last_offset = _read_offset(offset_path)

    with urllib.request.urlopen(MASTER_FILE_LIST, timeout=30) as resp:
        master_text = resp.read().decode("utf-8", errors="ignore")
    new_files = list_new_gkg_files(master_text, last_offset)
    if not new_files:
        return 0

    producer = None if dry_run else make_producer()
    published = 0
    reasons: Counter = Counter()
    for file_url in new_files:
        with urllib.request.urlopen(file_url, timeout=60) as resp:
            raw = resp.read()

        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            (name,) = zf.namelist()
            text = zf.read(name).decode("utf-8", errors="ignore")

        payloads = []
        for row in csv.reader(io.StringIO(text), delimiter="\t"):
            parsed = parse_gkg_row(row)
            if parsed is None or not passes_filter(parsed["themes"], parsed["source"], blacklist):
                reasons["theme"] += 1
                continue
            verdict = classify(parsed, dicts)
            reasons[verdict.reason] += 1
            if not verdict.accepted:
                continue
            parsed["country"] = verdict.country  # 파티션 키 (T064)
            payloads.append(json.dumps(parsed, ensure_ascii=False).encode("utf-8"))
        if payloads and producer is not None:
            produce_json(producer, INGEST_NEWS, payloads)
        published += len(payloads)
        _write_offset(offset_path, file_url)

    seen = sum(reasons.values())
    metrics.emit(
        "collector-gdelt",
        {metrics.INGEST_RELEVANCE_RATIO: published / seen if seen else 0.0},
        {"source": "gdelt"},
        by_reason={metrics.INGEST_GATE_ARTICLES: dict(reasons)},
    )
    LOG.info(
        f"수집 거름 — 파일 {len(new_files)} · 관측 {seen} · 발행 {published} · "
        f"분해 {dict(reasons)}"
    )
    return published


def _demo() -> None:
    """자체 점검 — 파서·필터·오프셋 순서 로직(pytest 대상 아님, 이 파일 소유자 자체 검증용)."""
    f1 = "http://data.gdeltproject.org/gdeltv2/20260828000000.gkg.csv.zip"
    f2 = "http://data.gdeltproject.org/gdeltv2/20260828001500.gkg.csv.zip"
    listing = f"1 {f1}\n1 {f2}\n"
    assert list_new_gkg_files(listing, None) == [f2]  # 최초 실행 — 최신 1개만
    assert list_new_gkg_files(listing, f1) == [f2]  # 오프셋 이후만 (누락 회수)
    assert list_new_gkg_files(listing, f2) == []  # 이미 다 처리 — 신규 없음

    row = [""] * 27
    row[1], row[3], row[4] = "20260901123000", "newspim.com", "https://newspim.com/a"
    row[7] = "ECON_STOCKMARKET;TAX_FNCACT_PRESIDENT;WB_1744"
    row[11], row[13], row[15] = "nvidia;samsung", "commerce department,GOV", "-2.5,1,2"
    row[25] = "srclc:kor;eng:Microsoft"
    row[26] = "<PAGE_TITLE>&#xC0BC;&#xC131;&#xC804;&#xC790; &amp;amp; SK</PAGE_TITLE>"
    parsed = parse_gkg_row(row)
    assert parsed["source"] == "newspim.com"
    assert "nvidia" in parsed["entities"] and "commerce department" in parsed["entities"]
    assert parsed["tone"] == -2.5  # row[15] = V1.5Tone (row[14]는 V2EnhancedOrganizations)
    assert parsed["title"] == "삼성전자 & SK"  # PAGE_TITLE 이중 디코딩
    assert parsed["lang"] == "ko" and parsed["published_at"].startswith("2026-09-01T12:30")
    assert parsed.keys() >= set(parse_entry_keys()), "RSS와 키 집합이 어긋나면 ETL이 버린다"
    assert passes_filter(parsed["themes"], parsed["source"], set())
    assert not passes_filter(parsed["themes"], parsed["source"], {"newspim.com"})
    # TAX_ 단독은 경제 뉴스가 아니다 — 이전 필터는 이걸 통과시켰다
    assert not passes_filter("TAX_FNCACT_POLICE;TAX_WORLDMAMMALS_HUMAN", "x.com", set())
    assert len(row) == 27 and parse_gkg_row(row[:16]) is None  # 짧은 행은 버린다


def parse_entry_keys() -> set[str]:
    """RSS 수집기가 내는 키 집합 — 두 수집기의 스키마 일치를 검증하기 위한 참조."""
    from collector.news_rss import parse_entry

    sample = parse_entry(
        {"link": "https://a.example/1", "title": "t",
         "published_parsed": (2026, 9, 4, 2, 45, 0, 0, 0, 0)},
        "s",
    )
    return set(sample)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--offset-file", default="state/gdelt_offset.txt")
    ap.add_argument(
        "--blacklist", default="filters/gdelt_domain_blacklist.txt", help="FR-003"
    )
    ap.add_argument("--dictionaries", default="dictionaries", help="관련성 게이트 사전")
    ap.add_argument("--once", action="store_true", help="한 번만 폴링하고 종료(테스트용)")
    ap.add_argument("--selfcheck", action="store_true", help="파서·필터 자체 점검만 하고 종료")
    args = ap.parse_args()

    if args.selfcheck:
        _demo()
        print("selfcheck OK")
        return 0

    while True:
        try:
            n = poll_once(
                Path(args.offset_file), Path(args.blacklist),
                dictionaries_dir=args.dictionaries,
            )
            LOG.info(f"published={n}")
        except Exception:
            LOG.exception("GDELT 폴링 실패 — 다음 주기에 재시도(오프셋 불변)")
        if args.once:
            return 0
        time.sleep(POLL_INTERVAL_SECONDS)


if __name__ == "__main__":
    raise SystemExit(main())
