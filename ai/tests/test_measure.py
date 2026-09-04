"""T060 — PG 토픽에서 기간 지표 표 산출 (`python -m quality.measure`).

단위 테스트는 PG 없이 행 → 토픽 dict → 표까지 확인하고, 통합 테스트는 실제 스키마에
`batch.persist`로 적재한 뒤 같은 경로로 읽는다(적재 코드와 읽기 SQL이 어긋나면 여기서 깨진다).
"""

from datetime import UTC, date, datetime

import pytest

from quality import measure

D = date(2026, 6, 2)


def _row(cluster_id, industry=None, impact=None, title=None, terms=(), n=3, country="kr"):
    conf = 0.5 if industry else None
    direction = "up" if industry else None
    return (cluster_id, country, D, industry, direction, impact, conf, title, list(terms), n)


def test_group_rows_merges_multi_industry_and_unlabeled():
    rows = [
        _row("c1", "semiconductor", "direct", "정식 제목", ("반도체", "수출")),
        _row("c1", "auto", "indirect", "정식 제목", ("반도체", "수출")),
        _row("c2"),
    ]
    topics = measure.group_rows(rows)
    assert len(topics) == 2
    c1, c2 = topics
    assert {lab["industry"] for lab in c1["industry_labels"]} == {"semiconductor", "auto"}
    assert c1["rep_keywords"] == [("반도체", 0.0), ("수출", 0.0)]
    assert c2["industry_labels"] == [] and c2["title"] is None


def test_render_table_reports_t048_metrics():
    topics = measure.group_rows([
        _row("c1", "semiconductor", "direct", "반도체 수출 급증", ("반도체", "수출")),
        _row("c2", "finance", "indirect", None, ("금리",), country="us"),
        _row("c3", n=2),
        _row("c4", n=2),
    ])
    table = measure.render_table(topics, D, D, noise=(6, 10))
    lines = table.splitlines()
    assert lines[0].startswith("| 지표 |") and len(lines) == 2 + 18
    cells = {ln.split(" | ")[0].strip("| "): ln.split(" | ")[1] for ln in lines[2:]}
    assert cells["토픽(군집)"] == "4"
    assert cells["노이즈 비율"] == "37.5%"
    assert cells["노이즈 비율 @min_cluster_size=2"] == "38.6%"  # T054 인용
    assert cells["커버리지 전체"] == "direct 25.0% · indirect 25.0% · none 50.0%"
    assert cells["커버리지 kr"] == "direct 33.3% · indirect 0.0% · none 66.7%"
    assert cells["근거 ID 통과율"] == "25.0%"
    assert cells["업종명 잔존율"] == "50.0%"  # 반도체 남음 1 / 라벨 토픽 2
    assert cells["국가×업종 셀 채움률"] == "6.7%"  # 2 / 30
    assert cells["LLM 비용(추정)"].endswith("크레딧")


def test_render_table_without_parquet_marks_noise_unknown():
    table = measure.render_table([], D, D, noise=None)
    assert "| 노이즈 비율 | — |" in table
    assert "| 근거 ID 통과율 | — |" in table


@pytest.mark.integration
def test_load_topics_from_real_schema(conn):
    pytest.importorskip("pyarrow")
    from batch import persist

    article = {"article_key": "https://a.example/1", "title": "삼성전자 반도체 수출",
               "source": "a.example", "published_at": datetime(2026, 6, 2, tzinfo=UTC)}
    persist.persist_topic(
        conn, cluster_id="c1", country_code="kr", occurred_on=D,
        industry_labels=[{"industry": "semiconductor", "direction": "up",
                          "impact": "direct", "confidence": 0.6}],
        articles=[article, {**article, "article_key": "https://a.example/2"}],
        rep_keywords=[("반도체", 1.0, "ko"), ("수출", 0.5, "ko")], companies=set(),
    )
    persist.persist_topic(
        conn, cluster_id="c2", country_code="us", occurred_on=D, industry_labels=[],
        articles=[{**article, "article_key": "https://b.example/1"}],
        rep_keywords=[("chip", 1.0, "en")], companies=set(),
    )
    conn.execute("UPDATE topic SET title = '반도체 수출', summary = 's', prompt_version = 'p', "
                 "generated_at = now() WHERE cluster_id = 'c1'")

    topics = measure.load_topics(conn, D, D)
    assert [(t["cluster_id"], t["article_count"]) for t in topics] == [("c1", 2), ("c2", 1)]
    assert topics[0]["rep_keywords"][0] == ("반도체", 0.0)  # weight 내림차순
    assert measure.load_topics(conn, date(2026, 6, 3), date(2026, 6, 3)) == []
    table = measure.render_table(topics, D, D, noise=None)
    assert "| 근거 ID 통과율 | 50.0% |" in table
    assert "| 커버리지 전체 | direct 50.0% · indirect 0.0% · none 50.0% |" in table
