"""업종 매핑 — 직접·간접 (T031, FR-009·010, arch §4).

직접: 개체명 사전 조회. 이 경로만 오매핑이 원리적으로 불가능하다(별칭 충돌이 없다는 전제).
간접: 매크로 키워드는 **게이트**일 뿐이고, 확신은 그날 변동 크기와 민감도에서만 나온다.
      conf = |민감도| × min(|Δ| / (CONF_K·σ₂₀), 1)   — 2σ 변동성 정규화

텍스트에서 방향을 읽지 않는다(§4-3). 방향은 그날 실제 매크로 변동 부호 × 민감도 부호.
"""

import re
import statistics
from collections.abc import Callable
from datetime import date
from functools import lru_cache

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
) -> tuple[dict[str, float], set[tuple[str, str]]]:
    """직접 매핑 — 군집 기사 원문 기준 언급 비율 ≥ DIRECT_MIN_RATIO인 업종만.

    반환: ({업종: 언급 비율}, {(market, code)} — topic_company 대상).

    언급은 두 곳에서 센다:
      1) 기사 원문(제목·요약)의 별칭 등장 — FR-009 "원문에서 센다"
      2) 원천 개체명 중 **매체 단위 오염 제외(FR-006)를 통과한 것**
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
        banned = excluded.get(art["source"], set())
        found: set[str] = set()

        text = f"{art.get('title', '')} {art.get('summary', '')}".lower()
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
