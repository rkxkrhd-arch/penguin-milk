"""간접 매핑이 쓸 매크로의 as-of 조회 (FR-010, S15P21E103-219).

일일 배치가 05:30에 도는데 그 시각에는 **어떤 원천도 그날 값을 갖고 있지 않다.**
`obs_date == 그날`을 정확히 요구하던 예전 조건은 백필에서만 참이었고, 일일 배치에서는
매일 거짓이라 간접 매핑이 조용히 0건이었다. 2026-09-10 실측: 토픽 34건 중 간접 0건,
`macro_daily`의 최신 관측은 09-09.

여기 테스트는 두 가지를 함께 고정한다.
  1. 그날 값이 있으면 예전과 똑같이 그날 값을 쓴다 — 백필 재현이 바뀌지 않는다(헌법 VI).
  2. 없으면 직전 확정 관측으로 내려가되, 너무 오래된 것은 쓰지 않는다.
"""

from datetime import date

import pytest

from batch.mapping import moves_asof
from common import config

D = date(2026, 9, 10)


def _row(variable: str, day: date, change: float | None):
    return {"variable": variable, "obs_date": day, "change_pct": change}


def _four(day: date, change: float = 1.0):
    return [_row(v, day, change) for v in ("rate", "oil", "fx", "gold")]


# --- 그날 값이 있을 때 (백필) ---


def test_same_day_wins():
    rows = _four(date(2026, 9, 9), 0.5) + _four(D, 1.5)
    moves, asof = moves_asof(rows, D)
    assert asof == D
    assert moves == {"rate": 1.5, "oil": 1.5, "fx": 1.5, "gold": 1.5}


def test_future_rows_are_never_used():
    # 헌법 VI — 미래 정보가 새면 과거 재현이 깨진다
    rows = _four(D, 1.0) + _four(date(2026, 9, 11), 9.9)
    moves, asof = moves_asof(rows, D)
    assert asof == D
    assert all(v == 1.0 for v in moves.values())


# --- 그날 값이 없을 때 (일일 배치) ---


def test_falls_back_to_latest_confirmed():
    # 2026-09-10 실환경 재현 — 최신 관측이 09-09뿐이다
    rows = _four(date(2026, 9, 8), 0.2) + _four(date(2026, 9, 9), 0.7)
    moves, asof = moves_asof(rows, D)
    assert asof == date(2026, 9, 9)
    assert moves == {"rate": 0.7, "oil": 0.7, "fx": 0.7, "gold": 0.7}


def test_only_the_asof_day_is_mixed_in():
    # 변수마다 다른 날을 섞지 않는다 — 같은 날의 변동만 한 벌로 쓴다
    rows = [_row("oil", date(2026, 9, 9), 1.0), _row("rate", date(2026, 9, 5), 5.0)]
    moves, asof = moves_asof(rows, D)
    assert asof == date(2026, 9, 9)
    assert moves == {"oil": 1.0}


def test_too_old_is_not_used():
    # 5일 넘게 비면 아예 안 붙인다 — 옛 변동을 붙이는 것이 "무변동"보다 나쁜 거짓이다
    old = D.replace(day=D.day - config.MACRO_ASOF_MAX_LAG_DAYS - 1)
    moves, asof = moves_asof(_four(old), D)
    assert moves == {}
    assert asof is None


def test_boundary_day_is_usable():
    edge = D.replace(day=D.day - config.MACRO_ASOF_MAX_LAG_DAYS)
    moves, asof = moves_asof(_four(edge, 0.3), D)
    assert asof == edge
    assert moves["oil"] == 0.3


# --- 값이 없는 행 ---


def test_null_change_is_skipped():
    """각 변수의 첫 관측일은 직전 관측이 없어 `change_pct`가 NULL이다."""
    rows = _four(date(2026, 9, 8), 0.4) + [_row(v, date(2026, 9, 9), None) for v in ("oil", "fx")]
    moves, asof = moves_asof(rows, D)
    assert asof == date(2026, 9, 8)  # NULL뿐인 09-09로 내려가 빈 손이 되지 않는다
    assert moves["oil"] == 0.4


def test_no_rows_at_all():
    assert moves_asof([], D) == ({}, None)


@pytest.mark.parametrize("change", [0.0, -1.25])
def test_zero_and_negative_moves_are_kept(change):
    # 0은 "안 움직인 날"이고 그것도 정보다 — 없는 것과 다르다
    moves, asof = moves_asof(_four(D, change), D)
    assert asof == D
    assert moves["fx"] == change
