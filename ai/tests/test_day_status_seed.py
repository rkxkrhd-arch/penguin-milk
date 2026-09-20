"""이미 채운 구간의 완료 기록 채우기 (009 FR-008 · tasks T011 "초기 적재").

이 도구가 지켜야 하는 것은 셋이다.

1. **판정 기준이 `report.run`과 같다** — 업종 라벨이 있는 행 중 `title IS NULL`이 0건이고
   라벨 행이 하나 이상이어야 끝난 날이다. 두 군데가 다르면 어느 쪽이 맞는지 알 수 없다.
2. **이미 있는 행을 덮지 않는다** — 그 행에는 그 실행이 끝난 시각이 들어 있다.
3. **덜 끝난 날을 적지 않는다** — 적으면 화면이 덜 채운 날을 열람 가능으로 말한다.
"""

from datetime import date

from backfill import day_status_seed as seed


def test_a_finished_day_is_recorded():
    rows, skipped = seed.plan_rows([("kr", date(2026, 7, 15), 0, 23)], set())
    assert [(r["country_code"], r["occurred_on"], r["topic_count"]) for r in rows] == [
        ("kr", date(2026, 7, 15), 23)
    ]
    assert skipped == []


def test_the_source_says_daily():
    """새벽 체인이 채운 구간을 뒤늦게 적는 것이다. 백필 체인은 자기가 이미 적었다."""
    rows, _ = seed.plan_rows([("us", date(2026, 7, 15), 0, 109)], set())
    assert rows[0]["source"] == "daily"


def test_a_day_with_missing_titles_is_not_recorded():
    """제목이 덜 붙은 날을 적으면 화면이 덜 채운 날을 열람 가능으로 말한다."""
    rows, skipped = seed.plan_rows([("kr", date(2026, 7, 15), 2, 194)], set())
    assert rows == []
    assert skipped[0][2].startswith("제목이 2/194")


def test_an_existing_record_is_left_alone():
    """그 행에는 그 실행이 끝난 시각과 그때의 토픽 수가 들어 있다. 덮으면 오늘로 바뀐다."""
    rows, skipped = seed.plan_rows(
        [("kr", date(2026, 7, 15), 0, 23)], {("kr", date(2026, 7, 15))}
    )
    assert rows == []
    assert skipped == [("kr", date(2026, 7, 15), "이미 기록이 있다")]


def test_a_day_without_labeled_rows_is_not_recorded():
    """라벨 행이 없으면 `topic_count = 0`이 사실인지 알 수 없다 — 사고의 흔적일 수 있다."""
    rows, skipped = seed.plan_rows([("jp", date(2026, 7, 15), 0, 0)], set())
    assert rows == []
    assert skipped[0][2] == "라벨 행이 없다"


def test_each_country_is_judged_on_its_own():
    """국가마다 산출이 다르다 — 날짜 하나로는 '일부 국가만 끝난 날'을 표현하지 못한다."""
    rows, _ = seed.plan_rows([
        ("kr", date(2026, 7, 15), 0, 23),
        ("us", date(2026, 7, 15), 3, 109),
        ("jp", date(2026, 7, 15), 0, 10),
    ], set())
    assert {r["country_code"] for r in rows} == {"kr", "jp"}


def test_the_query_uses_the_same_denominator_as_the_report_step():
    """`report.run._labeled_progress`와 같은 조건이어야 한다."""
    sql = " ".join(seed.SELECT_LABELED.split())
    assert "industry IS NOT NULL" in sql
    assert "count(*) FILTER (WHERE title IS NULL)" in sql
    assert sql.upper().startswith("SELECT")
