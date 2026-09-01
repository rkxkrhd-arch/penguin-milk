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
import io
import time
import urllib.request
from pathlib import Path

from common import metrics
from common.kafka import INGEST_NEWS, make_producer, produce_json

MASTER_FILE_LIST = "http://data.gdeltproject.org/gdeltv2/masterfilelist.txt"
POLL_INTERVAL_SECONDS = 15 * 60
# GDELT가 경제 뉴스 1차 거름으로 요구하는 최소 주제 태그(§2 — 전부는 아니고 대표적인 것들).
# 실측 튜닝 대상 — ai/filters/에 파일로 빼지 않은 이유는 GDELT 고유 태그 체계라 사전
# 6종(contracts/dictionaries.md)과 다른 층위이기 때문(DP-03 "소스별로 다르다").
ECONOMIC_THEMES = {"ECON_", "BUS_", "TAX_", "TRADE", "MARKET"}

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
    if domain.lower() in blacklist:
        return False
    return any(tag in themes for tag in ECONOMIC_THEMES)


def parse_gkg_row(row: list[str]) -> dict | None:
    """GKG 2.1 TSV 한 행 → raw/news 레코드(요약 없음 — GKG는 메타데이터만 준다).

    컬럼 순서(공식 GKG 2.1 스펙): 3=SourceCommonName, 4=DocumentIdentifier,
    9=V1Themes, 12=V2.1Persons, 14=V2.1Organizations, 15=V1.5Tone.
    """
    if len(row) < 16:
        return None
    domain, url, themes = row[3], row[4], row[8]
    persons = [p for p in row[11].split(";") if p]
    orgs = [o.split(",")[0] for o in row[13].split(";") if o]
    tone_field = row[14].split(",")[0] if row[14] else ""
    try:
        tone = float(tone_field)
    except ValueError:
        tone = None
    return {
        "url": url,
        "source": domain,
        "themes": themes,
        "entities": sorted({*persons, *orgs}),
        "tone": tone,
    }


def poll_once(offset_path: Path, blacklist_path: Path, dry_run: bool = False) -> int:
    """한 번 폴링 — 새 GKG 파일들을 처리해 발행한 레코드 수를 반환."""
    blacklist = _load_blacklist(blacklist_path)
    last_offset = _read_offset(offset_path)

    with urllib.request.urlopen(MASTER_FILE_LIST, timeout=30) as resp:
        master_text = resp.read().decode("utf-8", errors="ignore")
    new_files = list_new_gkg_files(master_text, last_offset)
    if not new_files:
        return 0

    producer = None if dry_run else make_producer()
    published = 0
    for file_url in new_files:
        with urllib.request.urlopen(file_url, timeout=60) as resp:
            raw = resp.read()
        import zipfile

        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            (name,) = zf.namelist()
            text = zf.read(name).decode("utf-8", errors="ignore")

        payloads = []
        for row in csv.reader(io.StringIO(text), delimiter="\t"):
            parsed = parse_gkg_row(row)
            if parsed is None or not passes_filter(parsed["themes"], parsed["source"], blacklist):
                continue
            import json

            payloads.append(json.dumps(parsed, ensure_ascii=False).encode("utf-8"))
        if payloads and producer is not None:
            produce_json(producer, INGEST_NEWS, payloads)
        published += len(payloads)
        _write_offset(offset_path, file_url)

    metrics.emit("collector-gdelt", {}, {"files": str(len(new_files))})
    return published


def _demo() -> None:
    """자체 점검 — 파서·필터·오프셋 순서 로직(pytest 대상 아님, 이 파일 소유자 자체 검증용)."""
    f1 = "http://data.gdeltproject.org/gdeltv2/20260828000000.gkg.csv.zip"
    f2 = "http://data.gdeltproject.org/gdeltv2/20260828001500.gkg.csv.zip"
    listing = f"1 {f1}\n1 {f2}\n"
    assert list_new_gkg_files(listing, None) == [f2]  # 최초 실행 — 최신 1개만
    assert list_new_gkg_files(listing, f1) == [f2]  # 오프셋 이후만 (누락 회수)
    assert list_new_gkg_files(listing, f2) == []  # 이미 다 처리 — 신규 없음

    row = [""] * 16
    row[3], row[4], row[8] = "newspim.com", "https://newspim.com/a", "ECON_TRADE;WB_1744"
    row[11], row[13], row[14] = "nvidia;samsung", "commerce department,GOV", "-2.5,1,2"
    parsed = parse_gkg_row(row)
    assert parsed["source"] == "newspim.com"
    assert "nvidia" in parsed["entities"] and "commerce department" in parsed["entities"]
    assert parsed["tone"] == -2.5
    assert passes_filter(parsed["themes"], parsed["source"], set())
    assert not passes_filter(parsed["themes"], parsed["source"], {"newspim.com"})


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--offset-file", default="state/gdelt_offset.txt")
    ap.add_argument(
        "--blacklist", default="filters/gdelt_domain_blacklist.txt", help="FR-003"
    )
    ap.add_argument("--once", action="store_true", help="한 번만 폴링하고 종료(테스트용)")
    ap.add_argument("--selfcheck", action="store_true", help="파서·필터 자체 점검만 하고 종료")
    args = ap.parse_args()

    if args.selfcheck:
        _demo()
        print("selfcheck OK")
        return 0

    while True:
        try:
            n = poll_once(Path(args.offset_file), Path(args.blacklist))
            LOG.info(f"published={n}")
        except Exception:
            LOG.exception("GDELT 폴링 실패 — 다음 주기에 재시도(오프셋 불변)")
        if args.once:
            return 0
        time.sleep(POLL_INTERVAL_SECONDS)


if __name__ == "__main__":
    raise SystemExit(main())
