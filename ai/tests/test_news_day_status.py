"""T011 통합 테스트 — `news_day_status` 완료 기록 (009 FR-008, plan §Phase 0 R7).

실행: PG_DSN 환경 변수 + `pytest -m integration`
스키마는 매 실행 임시 스키마에 specs/001-foundation/schema.sql을 적용해 격리한다(conftest `conn`).

이 표가 있어야 하는 이유가 곧 이 파일이 지키는 것이다 — **백필이 끝났는데 토픽이 0건인 날과
아직 안 채운 날을 구분한다**(SC-005). 토픽이 있는지로 판정하면 둘이 같아 보인다.
"""

from datetime import UTC, date, datetime

import pytest

psycopg = pytest.importorskip("psycopg")

from common import pg  # noqa: E402

pytestmark = pytest.mark.integration

KR = "kr"
W1 = date(2020, 2, 3)      # 확정 창 W1 첫날
W1_NEXT = date(2020, 2, 4)


def _row(**over):
    row = {
        "country_code": KR,
        "occurred_on": W1,
        "topic_count": 12,
        "completed_at": datetime(2026, 9, 15, 3, 0, tzinfo=UTC),
        "source": "backfill",
    }
    row.update(over)
    return row


def test_rerun_updates_the_same_row(conn):
    """멱등 — 같은 국가 × 날짜를 다시 기록하면 행이 늘지 않고 값만 갱신된다."""
    pg.upsert_news_day_status(conn, _row(topic_count=12))
    pg.upsert_news_day_status(
        conn,
        _row(topic_count=15, completed_at=datetime(2026, 9, 16, 3, 0, tzinfo=UTC), source="daily"),
    )
    conn.execute("SELECT count(*) FROM news_day_status")
    assert conn.fetchone()[0] == 1
    conn.execute("SELECT topic_count, source FROM news_day_status")
    assert conn.fetchone() == (15, "daily")


def test_country_is_part_of_the_key(conn):
    """국가 × 날짜가 단위다 — 같은 날짜라도 국가가 다르면 다른 행이다.

    1일치 E2E에서 국가마다 산출이 달랐다(us 토픽 188행 · jp 19행). 날짜 하나로 두면
    "일부 국가만 끝난 날"을 표현하지 못한다.
    """
    pg.upsert_news_day_status(conn, _row(country_code="us", topic_count=188))
    pg.upsert_news_day_status(conn, _row(country_code="jp", topic_count=19))
    conn.execute("SELECT country_code, topic_count FROM news_day_status ORDER BY country_code")
    assert conn.fetchall() == [("jp", 19), ("us", 188)]


def test_zero_topic_day_is_distinguishable_from_unfilled_day(conn):
    """**이 표를 만든 이유다**(SC-005 · FR-013).

    백필이 끝났는데 토픽이 0건인 날은 행이 있고 `topic_count = 0`이다. 아직 안 채운 날은
    행 자체가 없다. 토픽이 있는지로 판정하면 이 둘이 똑같이 빠진다.
    """
    pg.upsert_news_day_status(conn, _row(occurred_on=W1, topic_count=0))
    rows = pg.read_news_day_status(conn, W1, W1_NEXT, country=KR)

    assert [r["occurred_on"] for r in rows] == [W1], "안 채운 날짜는 행이 없다"
    assert rows[0]["topic_count"] == 0, "끝났지만 토픽이 0건인 날"


def test_range_read_keeps_the_holes(conn):
    """구간 중간의 구멍이 그대로 남는다 — min·max 두 값만 보면 구멍이 숨는다(FR-008)."""
    for day in (date(2020, 2, 3), date(2020, 2, 5)):
        pg.upsert_news_day_status(conn, _row(occurred_on=day))

    rows = pg.read_news_day_status(conn, date(2020, 2, 1), date(2020, 2, 7), country=KR)
    got = [r["occurred_on"] for r in rows]

    assert got == [date(2020, 2, 3), date(2020, 2, 5)]
    assert date(2020, 2, 4) not in got, "2월 4일은 안 채운 날이므로 빠져 있어야 한다"


def test_range_read_across_countries(conn):
    """국가를 주지 않으면 그 구간의 모든 국가 행을 준다.

    **어느 국가까지 끝나야 그 날짜를 열 수 있는지는 여기서 정하지 않는다** — US2 화면이
    정할 몫이다. 이 조회는 있는 그대로를 준다.
    """
    pg.upsert_news_day_status(conn, _row(country_code="kr", topic_count=3))
    pg.upsert_news_day_status(conn, _row(country_code="us", topic_count=0))

    rows = pg.read_news_day_status(conn, W1, W1)

    assert {(r["country_code"], r["topic_count"]) for r in rows} == {("kr", 3), ("us", 0)}


def test_source_is_constrained(conn):
    """`source`는 `daily`·`backfill` 둘뿐이다 — 오타가 조용히 들어가지 않는다."""
    with pytest.raises(psycopg.errors.CheckViolation):
        pg.upsert_news_day_status(conn, _row(source="manual"))


def test_negative_topic_count_is_rejected(conn):
    with pytest.raises(psycopg.errors.CheckViolation):
        pg.upsert_news_day_status(conn, _row(topic_count=-1))
