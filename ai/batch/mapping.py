"""업종 매핑 — 직접·간접 (T031, FR-009·010, arch §4).

직접: 개체명 사전 조회. 이 경로만 오매핑이 원리적으로 불가능하다(별칭 충돌이 없다는 전제).
간접: 매크로 키워드는 **게이트**일 뿐이고, 확신은 그날 변동 크기와 민감도에서만 나온다.
      conf = |민감도| × min(|Δ| / (CONF_K·σ₂₀), 1)   — 2σ 변동성 정규화

텍스트에서 방향을 읽지 않는다(§4-3). 방향은 그날 실제 매크로 변동 부호 × 민감도 부호.
"""

import csv
import re
import statistics
from collections.abc import Callable
from datetime import date
from functools import lru_cache
from pathlib import Path

from common import config
from common.dictionaries import Dictionaries

# 법인격 접미사 — 개체명 정규화 (arch §4-1 normalize)
_SUFFIX_RE = re.compile(
    r"\s*(?:,)?\s*(?:inc|corp|corporation|co|ltd|limited|plc|ag|sa|nv|llc)\.?$|주식회사",
    re.IGNORECASE,
)
_EPS = 1e-9


def normalize_entity(name: str) -> str:
    """대소문자 통일 + 법인격 접미사 제거."""
    return _SUFFIX_RE.sub("", name.strip()).strip().lower()


# ── 스포츠 기사 거부 (S15P21E103-182) ─────────────────────────────────────
# **프로 구단 이름이 모기업 이름과 같아서** 야구 기사가 종목으로 풀린다. 2026-09-09
# 화면에서 관측했다 — 야구 12건짜리 토픽에 업종 `자동차`와 종목 `기아`·`KT`가 붙었다.
#
# `기아`와 `KT`를 별칭에서 빼는 방향은 택할 수 없다. **둘 다 정식 상호다** — 기아는
# 2021년에 `기아자동차`에서 상호를 바꿨고 KT의 표기가 곧 `KT`다. 빼면 그 회사를 주
# 경로로 못 찾는다.
#
# 그래서 **회사가 아니라 기사를 거른다.** 스포츠 고유 어휘가 있으면 그 기사에서는
# 종목을 붙이지 않는다.
#
# 목록을 코드가 아니라 `filters/sports_veto.csv`에 두는 이유: 원천이 바뀌면 늘려야
# 하는데 그때마다 코드를 고치게 하면 팀원이 손대지 못한다. 사전 6종과 같은 취급이다.
#
# **`경기`·`감독`·`선수`·`시즌`·`우승`은 넣지 않는다.** 경기 침체, 감독 기관, 성수기
# 시즌처럼 경제 기사가 그대로 쓰는 말이라 진짜 기사를 잃는다. 목록에는 그 말들과
# 충돌하지 않는 것만 담았다.
_VETO_PATH = Path(__file__).resolve().parents[1] / "filters" / "sports_veto.csv"


_STRONG, _WEAK = "strong", "weak"
# `weak` 거부어는 서로 다른 것이 이 개수 이상 있어야 거부한다. 아래 `is_sports` 참고.
_WEAK_MIN_DISTINCT = 2
_Matchers = tuple[Callable[[str], bool], ...]


@lru_cache(maxsize=1)
def _sports_matchers() -> tuple[_Matchers, _Matchers]:
    """거부어를 한 번만 읽어 (strong 판정기들, weak 판정기들)로 만든다. 수집기는
    폴링마다 `map_direct`를 부른다.

    파일이 없으면 아무것도 거부하지 않는다. 거부는 **보수적인 실패**가 안전한 쪽이다 —
    필터가 사라져 오매핑이 돌아오는 것은 화면에서 보이지만, 필터가 과해 진짜 기사가
    빠지는 것은 아무 데도 안 보인다.

    `strength` 칸이 비어 있거나 모르는 값이면 `weak`로 다룬다 — 새 말을 넣는 사람이
    등급을 빠뜨렸을 때 혼자서 기사를 거부하는 쪽으로 기울지 않게 한다.

    **같은 말이 두 줄 있으면 하나로 접는다.** `is_sports`가 weak를 "서로 다른 것이 둘"로
    세므로, 중복 행을 그대로 두면 `버디` 한 줄이 실수로 두 번 들어간 것만으로 `갤럭시
    버디2 출시`가 거부된다(코드리뷰 5회차). 등급이 서로 다르면 `weak`가 이긴다 — 위와
    같은 이유로 거부하는 쪽으로 기울지 않는다.
    """
    if not _VETO_PATH.exists():
        return (), ()
    strength_of: dict[str, str] = {}
    with _VETO_PATH.open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            term = (row.get("term") or "").strip().lower()
            if not term:
                continue
            strength = (row.get("strength") or "").strip().lower()
            if strength != _STRONG:
                strength = _WEAK
            seen = strength_of.get(term)
            strength_of[term] = _WEAK if _WEAK in (seen, strength) else _STRONG
    strong = tuple(_text_matcher(t) for t, s in strength_of.items() if s == _STRONG)
    weak = tuple(_text_matcher(t) for t, s in strength_of.items() if s == _WEAK)
    return strong, weak


def is_sports(text: str) -> bool:
    """스포츠 기사로 볼 어휘가 있는가. `text`는 이미 소문자여야 한다.

    **판정기를 `_text_matcher`와 공유한다.** 라틴 약어에 단어 경계를 주고 한국어는
    부분 문자열로 보는 규칙이 그대로 필요하다. 처음에 전부 부분 문자열로 짰다가
    코드리뷰(2026-09-09)에서 반례를 받았다.

        AMD, FPGA 사업 확대          ← `fpga` 안의 `pga`에 걸려 AMD를 잃는다
        삼성전자, 신제품 흥행 안타깝다  ← `안타`에 걸린다

    `_text_matcher`의 주석이 같은 함정을 이미 적어 두었다 — `ford`가 `Stanford`에
    걸리면 안 된다는 것이고, **"헌법의 오매핑 0은 이 한 줄에 달려 있다"** 고 쓰여 있다.

    **거부어는 두 등급이다.** 한국어는 부분 문자열이라 한 단어짜리 거부어는 어딘가에
    반드시 들어간다. 리뷰 네 회차가 매번 새 충돌을 잡았고, 그 넷이 전부 같은 유형이었다.

        2회차  네오위즈 · 삼진제약 · 캐디락 · 선도타자      ← 회사 이름 안의 말
        3회차  수출 구원투수 · 실적 홈런                    ← 경제 기사의 비유
        4회차  갤럭시 버디 · 매수 타점 · 베어스턴스          ← 제품명 · 주식 용어 · 금융회사

    목록을 다듬어서는 끝나지 않는다. 그래서 **말 하나로 기사를 거부하는 것은 `strong`
    (리그명·신인 드래프트·불펜·완봉·페널티킥)으로 한정하고, 나머지(`weak`: 구단명·타석·
    타점·버디·홀인원·골키퍼·pga·프리킥)는 서로 다른 것이 둘 이상 있어야 거부한다.**
    strong의 기준은 아래 한 가지다 — "경제 기사에 절대 안 나온다"가 **아니다.** 그런 말은
    없다는 것을 여덟 회차가 보여줬다. 야구 기사는 구단 둘을 함께 말하거나 구단명과
    타석·타점을 같이 쓰므로 걸리고, `갤럭시 버디2 출시`·`베어스턴스 위기 재연`·`기아,
    매수 타점 분석`은 하나뿐이라 통과한다. 5회차가 `골키퍼`(탈레스 제품명, "포트폴리오의
    골키퍼")를, 6회차가 `pga`(폴리감마글루탐산, 화장품 DOCTORS PGA)를 잡아 weak로 내렸다 —
    라틴 약어는 단어 경계가 있어도 **약어 자체가 다른 뜻**이면 소용없다.

    **잃는 것도 있다.** 구단명 하나만 나오는 짧은 기사(`라이온즈 3연패`)는 거부하지
    못한다. 대신 `기아, 타이거즈 후원 계약 확대` 같은 후원·중계권 기사가 통과하게 됐다 —
    3회차까지는 알고 잃던 것이다. 한 단어 거부보다 이쪽이 낫다: 야구 기사 한 건이 새는
    것은 군집의 언급 비율(DIRECT_MIN_RATIO)이 한 번 더 걸러 주지만, 경제 기사가
    거부되는 것은 아무 데서도 걸러 주지 않는다.

    다만 그 그물은 **동질 군집에서는 약하다.** 야구 군집은 기사 전부가 야구라, 새는 기사가
    12건 중 4건만 돼도 0.33으로 임계 0.3을 넘는다. 그래서 야구 기사에 거의 반드시 있는
    `kbo`·`프로야구`는 `strong`으로 둔다 — `티빙, KBO 효과로 반등` 같은 **스포츠 산업**
    기사(중계권·구단 실적)를 잃는 것을 알고 택한다(코드리뷰 6회차). 이 말들을 weak로
    내리면 1회차가 잡은 `KBO 외국인 선수, 100만 달러 계약`이 매크로 경로로 되살아난다.
    `kbl`도 같다. 7회차가 요하네스버그 거래소의 종목 코드 KBO와 룩셈부르크 은행 KBL을
    들었는데, 국내 경제 피드에서 그 뜻으로 나올 빈도는 리그명으로 나올 빈도에 비할 바가
    아니다. **strong의 기준은 "경제 기사에 절대 안 나온다"가 아니라 "스포츠 뜻으로 나오는
    빈도가 압도적이고, weak로 내리면 그 종목 기사를 막을 다른 표지가 없다"이다.**
    `프리킥`은 그 기준에 못 미쳐 weak로 내렸다(창업 강연을 축구에 빗댄 실제 제목) —
    축구 기사는 우리 종목에 거의 붙지 않아 잃는 것이 작다. `완봉`은 기사 본문의 소비자
    후기("맥주와 먹으면 완봉")에서 한 번 보였고 제목·요약에서는 본 적이 없어 strong으로
    둔다(8회차).

    **반대쪽 손실도 있고, 이것은 알고 받아들인다.** 구단 둘을 함께 말하는 경제 기사
    (`삼성전자·LG전자, 라이온즈·트윈스 활용한 스마트폰 마케팅 확대`)는 거부된다. 어떤 단어
    규칙도 반례를 **구성**할 수는 있다 — 5회차 리뷰가 그것을 보여줬다. 임계를 3으로
    올리면 야구 기사를 더 놓치고, 문맥을 읽으려면 규칙이 아니라 모델이 필요하다. 그래서
    이 임계는 리뷰가 아니라 **하루치 실측**으로 정한다. 그 전까지 구단 마케팅 기사 한
    유형을 잃는다.

    새 말을 넣을 때는 **기본을 `weak`로** 한다. `strong`은 위의 기준 — 스포츠 뜻으로
    나오는 빈도가 압도적이고, weak로 내리면 그 종목 기사를 막을 다른 표지가 없다 — 를
    둘 다 만족할 때만 준다. 경제 용례가 하나 있다는 것만으로 내리지는 않되, 그 용례를
    CSV의 note에 적어 다음 사람이 빈도를 다시 판단할 수 있게 한다.
    """
    strong, weak = _sports_matchers()
    if any(matches(text) for matches in strong):
        return True
    return sum(1 for matches in weak if matches(text)) >= _WEAK_MIN_DISTINCT


def texts_for_indirect(articles: list[dict]) -> list[str]:
    """간접 매핑(`map_indirect`)에 넘길 군집 원문 — 스포츠 기사는 뺀다 (S15P21E103-182).

    `map_direct`가 스포츠 기사에 종목을 안 붙여도, 배치는 군집 **전체** 원문을 이어서
    매크로 게이트를 본다. 야구 기사의 `100만 달러 계약`이 `fx` 게이트를 열면 그 군집에
    간접 라벨이 붙는다 — 게이트(`relevance.classify`)에서 막은 것과 같은 우회가
    재처리·백필에서 다시 열린다(코드리뷰 2회차 2026-09-09).

    여기 두는 이유는 "어떤 기사가 스포츠인가"의 판정 규칙을 `map_direct`와 한 곳에 두기
    위해서다. `run.py`가 직접 걸러 내면 텍스트를 만드는 방식(`title + summary`)까지
    두 벌이 된다.
    """
    kept: list[str] = []
    for art in articles:
        text = f"{art.get('title', '')} {art.get('summary', '')}"
        if not is_sports(text.lower()):
            kept.append(text)
    return kept


@lru_cache(maxsize=4096)
def _text_matcher(name: str) -> Callable[[str], bool]:
    """원문에서 별칭을 찾는 판정기. 문자 체계에 따라 규칙이 다르다.

    **라틴 문자 별칭은 단어 경계를 지켜야 한다.** 부분 문자열로 찾으면 `ford`가
    `Stanford`·`Oxford`·`Fordham`에, `intel`이 `intelligence`에 걸려 오매핑이 된다
    (2026-09-02 GDELT 실데이터에서 전부 실제로 등장하는 표기다). 헌법의 "오매핑 0"은
    이 한 줄에 달려 있다.

    반대로 **한국어·CJK는 부분 문자열이 맞다** — 조사가 붙어(`엔비디아의`) 경계가
    생기지 않고, 애초에 공백으로 단어를 나누지 않는다.
    """
    if any("가" <= ch <= "힣" or "一" <= ch <= "鿿" for ch in name):
        return lambda text: name in text
    pattern = re.compile(rf"(?<![0-9a-z]){re.escape(name)}(?![0-9a-z])")
    return lambda text: pattern.search(text) is not None


def _to_industry(name: str, dicts: Dictionaries) -> tuple[str, tuple[str, str] | None] | None:
    """정규화된 이름 → (업종, 종목키 또는 None). 거래 종목이 먼저, 다음이 열람 전용국 기업."""
    ticker = dicts.alias.get(name)
    if ticker is not None:
        industry = dicts.ticker_industry.get(ticker)
        return (industry, ticker) if industry else None
    industry = dicts.foreign_industry.get(name)
    return (industry, None) if industry else None


def map_direct(
    articles: list[dict],
    dicts: Dictionaries,
    excluded: dict[str, set[str]],
    ambient: set[str] | frozenset = frozenset(),
) -> tuple[dict[str, float], set[tuple[str, str]]]:
    """직접 매핑 — 군집 기사 원문 기준 언급 비율 ≥ DIRECT_MIN_RATIO인 업종만.

    반환: ({업종: 언급 비율}, {(market, code)} — topic_company 대상).

    언급은 두 곳에서 센다:
      1) 기사 원문(제목·요약)의 별칭 등장 — FR-009 "원문에서 센다"
      2) 원천 개체명 중 **매체 단위 오염 제외(FR-006)와 편재 개체명 제외를 통과한 것**

    `ambient`는 파티션 전역 기저율이 높은 개체명이다(S15P21E103-205). 기저율이 이미
    임계보다 높으면 언급 비율만으로는 무작위 군집을 걸러내지 못하므로, 개체명 경로에서
    빼고 센다. **원문 별칭 경로에는 걸지 않는다** — 군집 제목이 실제로 그 기업을 말하면
    라벨은 붙어야 한다.
    대표 키워드 상위 8개는 판정에 쓰지 않는다(§3의 역설).
    한 기사가 같은 업종을 여러 번 언급해도 1건으로 센다(비율의 분모가 기사 수라서).
    """
    total = len(articles)
    if total == 0:
        return {}, set()

    names = sorted(set(dicts.alias) | set(dicts.foreign_industry), key=len, reverse=True)
    matchers = [(name, _text_matcher(name)) for name in names]

    hits: dict[str, int] = {}
    companies: set[tuple[str, str]] = set()
    for art in articles:
        banned = excluded.get(art["source"], set()) | ambient
        found: set[str] = set()

        text = f"{art.get('title', '')} {art.get('summary', '')}".lower()
        # 스포츠 기사는 종목을 붙이지 않는다 (S15P21E103-182). 판정을 텍스트를 만든
        # 직후에 두는 이유는 아래 두 경로(원문 별칭·원천 개체명)를 **함께** 막기
        # 위해서다 — 개체명 쪽만 열어 두면 GDELT가 태깅한 `KIA`가 그대로 들어온다.
        if is_sports(text):
            continue
        if text.strip():
            found.update(name for name, matches in matchers if matches(text))

        for entity in art.get("entities") or []:
            name = normalize_entity(entity)
            if name and name not in banned:
                found.add(name)

        industries: set[str] = set()
        for name in found:
            resolved = _to_industry(name, dicts)
            if resolved is None:
                continue
            industry, ticker = resolved
            industries.add(industry)
            if ticker is not None:
                companies.add(ticker)
        for industry in industries:
            hits[industry] = hits.get(industry, 0) + 1

    labels = {
        industry: count / total
        for industry, count in hits.items()
        if count / total >= config.DIRECT_MIN_RATIO
    }
    # 임계 미달로 버려진 업종의 종목은 topic_company에도 남기지 않는다
    if not labels:
        return {}, set()
    return labels, companies


def macro_gate_open(lowered_text: str, terms: set[str]) -> bool:
    """매크로 게이트 — 별칭과 **같은** 단어 경계 규칙을 쓴다.

    부분 문자열로 보면 영어 `rate`가 `corporate`·`accurate`·`moderate`에 걸린다.
    사전이 한국어 전용이던 동안은 드러나지 않던 함정이고, T048 결정 A에서 이 게이트가
    수집 유입까지 결정하게 되면서 오탐 비용이 커졌다(`batch/relevance.py`).
    """
    return any(_text_matcher(term.lower())(lowered_text) for term in terms)


def sigma_asof(rows: list[dict], variable: str, target: date) -> float:
    """그 날짜 **직전** SIGMA_WINDOW 관측의 change_pct 표준편차.

    target 당일과 그 이후 행은 쓰지 않는다 — 2차 as-of 게이트에서 미래 정보가 새면
    과거 재현이 깨진다(헌법 VI). rows: macro_daily 행들(variable·obs_date·change_pct).
    """
    past = sorted(
        (r for r in rows if r["variable"] == variable and r["obs_date"] < target),
        key=lambda r: r["obs_date"],
    )
    window = [float(r["change_pct"]) for r in past[-config.SIGMA_WINDOW :]]
    if len(window) < 2:
        return 0.0  # 워밍업 부족 — σ≈0으로 다뤄 cap에 걸리게 한다(미니 백필이 채운다)
    return statistics.stdev(window)


def map_indirect(
    texts: list[str],
    macro_keywords: dict[str, set[str]],
    sensitivity: dict[tuple[str, str], float],
    moves: dict[str, float],
    sigma: dict[str, float],
) -> dict[str, tuple[str, float]]:
    """간접 매핑 — {업종: (방향, 확신)}. 확신 < INDIRECT_MIN_CONF는 제외.

    매크로 키워드는 **어느 변수를 볼지 정하는 게이트**다 — 개수·빈도·문장 표현은
    확신과 방향에 들어가지 않는다(FR-010). 한 업종이 여러 변수에 걸리면 확신이 큰 쪽을 쓴다.
    """
    blob = " ".join(texts).lower()
    out: dict[str, tuple[str, float]] = {}

    for variable, terms in macro_keywords.items():
        if not macro_gate_open(blob, terms):
            continue  # 게이트 닫힘 — 그 변수는 아예 보지 않는다
        move = moves.get(variable, 0.0)
        if move == 0.0:
            continue  # 안 움직인 날은 확신 0 (SC-005)

        # σ≈0(장기 동결 후 첫 변경)이면 z가 커져 cap 1.0 — 의도된 동작. eps는 0나눗셈만 막는다
        z = abs(move) / max(config.CONF_K * sigma.get(variable, 0.0), _EPS)
        damped = min(z, 1.0)

        for (var, industry), coef in sensitivity.items():
            if var != variable:
                continue
            conf = abs(coef) * damped
            if conf < config.INDIRECT_MIN_CONF:
                continue
            direction = "up" if coef * move > 0 else "down"
            prev = out.get(industry)
            if prev is None or conf > prev[1]:
                out[industry] = (direction, conf)
    return out
