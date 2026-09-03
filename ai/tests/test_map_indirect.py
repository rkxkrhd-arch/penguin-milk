"""T021 — 간접 매핑 2σ 확신식 (FR-010, arch §4-2·§4-4).

conf = |민감도| × min(|Δ| / (CONF_K·σ), 1). 매크로 키워드는 게이트만(1개면 열림).
방향 = sign(그날 변동) × sign(민감도). conf < INDIRECT_MIN_CONF → 매핑 없음.
σ = 그 날짜 기준 직전 SIGMA_WINDOW 영업일 change_pct 표준편차 (as-of — 미래 누수 금지).
"""

import statistics
from datetime import date, timedelta

from batch.mapping import map_indirect, sigma_asof
from common import config

MACRO_KEYWORDS = {
    "rate": {"금리", "연준", "fomc", "기준금리"},
    "oil": {"유가", "wti", "opec", "원유"},
    "fx": {"환율", "달러", "원달러"},
    "gold": {"금값", "금 가격"},
}
SENSITIVITY = {
    ("rate", "semiconductor"): -0.6,
    ("rate", "finance"): +0.5,
    ("oil", "oil"): +0.8,
    ("oil", "auto"): -0.4,
}


def _run(texts, moves, sigma):
    return map_indirect(texts, MACRO_KEYWORDS, SENSITIVITY, moves, sigma)


def test_3sigma_caps_at_1():
    # 3σ 상승 — 변동 항이 cap 1.0, conf = |민감도|
    out = _run(["금리 인상과 연준"], {"rate": +0.03}, {"rate": 0.01})
    assert out["semiconductor"] == ("down", 0.6)  # coef -0.6 × 상승 → 악재
    assert out["finance"] == ("up", 0.5)


def test_no_move_no_mapping():
    # 매크로가 안 움직인 날 — 확신 0, 매핑 없음 (SC-005)
    assert _run(["금리 동결 발표"], {"rate": 0.0}, {"rate": 0.01}) == {}


def test_single_keyword_gate_with_big_move():
    # ★ 옛 식의 사각지대 해소 — 키워드 1개(게이트)라도 큰 변동이면 매핑
    out = _run(["금리 얘기 하나뿐"], {"rate": +0.10}, {"rate": 0.01})
    assert out["semiconductor"][0] == "down"


def test_keyword_count_does_not_change_conf():
    # 키워드 개수·빈도는 확신에 안 들어간다 — 1개나 4개나 같은 conf
    one = _run(["금리"], {"rate": +0.03}, {"rate": 0.01})
    four = _run(["금리 연준 fomc 기준금리 금리 금리"], {"rate": +0.03}, {"rate": 0.01})
    assert one == four


def test_ordinary_half_sigma_day_is_quiet():
    # 0.5σ 평범한 날 — 최강 민감도(0.8)로도 conf 0.2 < 0.4
    assert _run(["유가 wti 상승"], {"oil": 0.01}, {"oil": 0.02}) == {}


def test_sigma_zero_first_change_after_freeze():
    # 동결 후 첫 변경 — σ≈0이면 cap 1.0 (eps는 0나눗셈만 방지)
    out = _run(["기준금리 인상"], {"rate": +0.0025}, {"rate": 0.0})
    assert out["finance"] == ("up", 0.5)


def test_direction_sign_rule():
    # 방향 = sign(변동) × sign(민감도)
    down_move = _run(["금리 인하"], {"rate": -0.03}, {"rate": 0.01})
    assert down_move["semiconductor"][0] == "up"  # (-) × (-0.6) → 호재
    assert down_move["finance"][0] == "down"


def test_gate_closed_no_mapping_even_with_move():
    # 매크로 키워드가 원문에 없으면 큰 변동이어도 그 변수는 보지 않는다
    assert _run(["엔비디아 실적 발표"], {"rate": +0.10}, {"rate": 0.01}) == {}


def test_conf_threshold_uses_config():
    # conf가 정확히 임계면 채택 (≥)
    coef = config.INDIRECT_MIN_CONF  # |coef| = 0.4, cap 1.0이면 conf = 0.4
    out = map_indirect(
        ["유가"], MACRO_KEYWORDS, {("oil", "auto"): -coef}, {"oil": 0.10}, {"oil": 0.001}
    )
    assert out["auto"] == ("down", coef)


# --- σ as-of 산출 ---


def _macro_rows(values: list[float], end: date, variable="rate"):
    """end 직전 영업일들에 change_pct를 역순 배치한 rows. 주말 없는 단순 연속 날짜."""
    rows = []
    d = end - timedelta(days=len(values))
    for v in values:
        rows.append({"variable": variable, "obs_date": d, "change_pct": v})
        d += timedelta(days=1)
    return rows


def test_sigma_asof_uses_previous_window_only():
    target = date(2026, 8, 28)
    past = [0.01, -0.02, 0.015, 0.0, 0.03] * 4  # 20일
    rows = _macro_rows(past, target)
    # 미래·당일 행은 무시되어야 한다 (as-of)
    rows.append({"variable": "rate", "obs_date": target, "change_pct": 9.9})
    rows.append({"variable": "rate", "obs_date": target + timedelta(days=1), "change_pct": 9.9})
    got = sigma_asof(rows, "rate", target)
    assert abs(got - statistics.stdev(past)) < 1e-12


def test_sigma_asof_window_is_last_n():
    target = date(2026, 8, 28)
    vals = [5.0] * 10 + [0.01, -0.02, 0.015, 0.0, 0.03] * 4  # 앞 10일은 윈도우 밖
    rows = _macro_rows(vals, target)
    got = sigma_asof(rows, "rate", target)
    assert abs(got - statistics.stdev(vals[-config.SIGMA_WINDOW :])) < 1e-12


def test_sigma_asof_other_variable_ignored():
    target = date(2026, 8, 28)
    rows = _macro_rows([0.01, 0.02, 0.03], target) + _macro_rows(
        [9.0, 9.0, 9.0], target, variable="oil"
    )
    got = sigma_asof(rows, "rate", target)
    assert abs(got - statistics.stdev([0.01, 0.02, 0.03])) < 1e-12
