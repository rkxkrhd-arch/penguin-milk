"""T047 — 미니 백필 재개·멱등·예산 (FR-025·031, SC-007).

핵심은 **중단 후 재실행이 중단 없이 돌린 것과 같은 결과**를 낸다는 것이다.
2차 10년 백필이 이 패턴을 그대로 쓰므로(FR-031) 1차부터 여기서 고정한다.

파티션 처리 자체는 US1의 `batch.run.process_partition`이 하고, 백필은 루프·재개·
예산 가드만 얹는다 — 군집·매핑 로직을 복제하지 않는다.
"""

from datetime import date

import pytest

from backfill.run import (
    DEFAULT_BUDGET_CREDITS,
    DEFAULT_CREDITS_PER_TOPIC,
    BudgetExceeded,
    estimate_llm_credits,
    partitions,
    run_backfill,
)


class FakeProcessor:
    """`process_partition` 대역. 호출 기록과 완료 파티션을 흉내 낸다."""

    def __init__(
        self,
        topics_per_partition: int = 3,
        fail_on: tuple | None = None,
        articles: int = 100,
    ):
        self.calls: list[tuple[str, str]] = []
        self.done: set[tuple[str, str]] = set()
        self.topics_per_partition = topics_per_partition
        self.fail_on = fail_on
        self.articles = articles

    def __call__(self, country, date_str, warehouse, dictionaries_dir=None, macro_csv=None):
        if (country, date_str) == self.fail_on:
            raise KeyboardInterrupt("사용자 중단 흉내")
        if (country, date_str) in self.done:  # _SUCCESS 있음
            return {"skipped": True, "topics": 0, "labeled": 0, "articles": 0, "seconds": 0.0}
        self.calls.append((country, date_str))
        if self.articles == 0:  # 입력 없는 파티션 — _SUCCESS도 남지 않는다
            return {"skipped": False, "topics": 0, "labeled": 0, "articles": 0, "seconds": 0.0}
        self.done.add((country, date_str))
        return {
            "skipped": False,
            "topics": self.topics_per_partition,
            "labeled": self.topics_per_partition,
            "articles": self.articles,
            "seconds": 0.01,
        }


# ── 파티션 목록 ────────────────────────────────────────────────


def test_partitions_covers_range_and_countries():
    got = partitions(date(2026, 8, 26), date(2026, 8, 28), ["kr", "us"])
    assert len(got) == 6  # 3일 × 2국
    assert ("kr", "2026-08-26") in got and ("us", "2026-08-28") in got


def test_partitions_is_chronological():
    got = partitions(date(2026, 8, 26), date(2026, 8, 28), ["kr"])
    assert [d for _, d in got] == ["2026-08-26", "2026-08-27", "2026-08-28"]


def test_partitions_rejects_reversed_range():
    with pytest.raises(ValueError):
        partitions(date(2026, 8, 28), date(2026, 8, 26), ["kr"])


def test_partitions_single_day():
    assert partitions(date(2026, 8, 28), date(2026, 8, 28), ["kr"]) == [("kr", "2026-08-28")]


# ── 재개 (SC-007의 핵심) ────────────────────────────────────────


def test_resume_skips_completed_partitions(tmp_path):
    proc = FakeProcessor()
    first = run_backfill(
        date(2026, 8, 26), date(2026, 8, 28), ["kr"], str(tmp_path), processor=proc
    )
    assert first["processed"] == 3

    second = run_backfill(  # 같은 범위 재실행
        date(2026, 8, 26), date(2026, 8, 28), ["kr"], str(tmp_path), processor=proc
    )
    assert second["processed"] == 0
    assert second["skipped"] == 3
    assert len(proc.calls) == 3  # 실제 처리는 여전히 3번뿐 — 중복 처리 없음


def test_interrupt_then_resume_matches_uninterrupted(tmp_path):
    """중단 후 재실행 결과가 중단 없이 돌린 것과 같다 (SC-007)."""
    # 중단 없이 한 번에
    clean = FakeProcessor()
    run_backfill(date(2026, 8, 26), date(2026, 8, 30), ["kr"], str(tmp_path), processor=clean)

    # 3번째 파티션에서 중단 → 재실행
    broken = FakeProcessor(fail_on=("kr", "2026-08-28"))
    with pytest.raises(KeyboardInterrupt):
        run_backfill(date(2026, 8, 26), date(2026, 8, 30), ["kr"], str(tmp_path), processor=broken)
    assert broken.calls == [("kr", "2026-08-26"), ("kr", "2026-08-27")]  # 중단 전까지만

    broken.fail_on = None
    resumed = run_backfill(
        date(2026, 8, 26), date(2026, 8, 30), ["kr"], str(tmp_path), processor=broken
    )
    # 이미 끝난 2개는 건너뛰고 나머지 3개만
    assert resumed["processed"] == 3
    assert resumed["skipped"] == 2
    assert sorted(broken.done) == sorted(clean.done)  # 최종 상태 동일 — 중복 0


def test_no_duplicate_processing_within_one_run(tmp_path):
    proc = FakeProcessor()
    run_backfill(date(2026, 8, 26), date(2026, 8, 28), ["kr", "us"], str(tmp_path), processor=proc)
    assert len(proc.calls) == len(set(proc.calls))  # cluster_id 중복의 상류 원인 차단


# ── 예산 가드 (GMS 크레딧, SC-007) ─────────────────────────────


def test_credit_estimate_scales_with_topics():
    assert estimate_llm_credits(0) == 0
    small, large = estimate_llm_credits(100), estimate_llm_credits(1000)
    assert large > small > 0


def test_full_backfill_fits_only_on_the_cheap_tier():
    """3개월 ≈ 2,700 토픽. 팀 GMS 키는 총 10만 크레딧이고 일일 운영분도 남겨야 한다.

    2026-09-03 GMS 실측 단가로 계산하면 **haiku만 예산 안에 든다** — 이 산술이
    T055(티어 A/B)의 전제이므로 단가가 바뀌면 여기서 먼저 깨져야 한다.
    """
    assert estimate_llm_credits(2700, "claude-haiku-4-5-20251001") <= DEFAULT_BUDGET_CREDITS
    assert estimate_llm_credits(2700, "claude-sonnet-4-6") > DEFAULT_BUDGET_CREDITS
    assert estimate_llm_credits(2700, "claude-opus-4-5-20251101") > 100_000


def test_unknown_model_is_estimated_expensively():
    """가드는 보수적이어야 한다 — 모르는 모델을 싸게 잡으면 예산을 넘기고서야 안다."""
    assert estimate_llm_credits(10, "some-new-model") == 10 * DEFAULT_CREDITS_PER_TOPIC


def test_budget_guard_stops_before_overspending(tmp_path):
    proc = FakeProcessor(topics_per_partition=5000)  # 파티션 하나가 예산을 넘기게
    with pytest.raises(BudgetExceeded) as err:
        run_backfill(
            date(2026, 8, 26), date(2026, 8, 30), ["kr"],
            str(tmp_path), processor=proc, budget_credits=20,
        )
    assert "예산" in str(err.value)
    assert len(proc.calls) < 5  # 전부 돌기 전에 멈췄다


def test_mock_mode_costs_nothing(tmp_path):
    proc = FakeProcessor(topics_per_partition=5000)
    out = run_backfill(
        date(2026, 8, 26), date(2026, 8, 28), ["kr"],
        str(tmp_path), processor=proc, budget_credits=20, mock=True,
    )
    assert out["estimated_credits"] == 0  # 목 LLM은 비용 0 — 가드에 걸리지 않는다
    assert out["processed"] == 3


# ── 요약 ───────────────────────────────────────────────────────


def test_empty_partitions_counted_separately(tmp_path):
    """입력 없는 파티션을 '처리'로 세면 안 된다 — 수집이 안 된 것인지 군집이 안 된
    것인지 구분이 사라진다."""
    proc = FakeProcessor(articles=0)
    out = run_backfill(
        date(2026, 8, 26), date(2026, 8, 28), ["kr"], str(tmp_path), processor=proc
    )
    assert out["empty"] == 3
    assert out["processed"] == 0
    assert out["topics"] == 0


def test_empty_partition_is_retried_next_run(tmp_path):
    """입력이 없으면 _SUCCESS가 남지 않으므로 다음 실행이 다시 시도한다."""
    proc = FakeProcessor(articles=0)
    run_backfill(date(2026, 8, 26), date(2026, 8, 27), ["kr"], str(tmp_path), processor=proc)
    run_backfill(date(2026, 8, 26), date(2026, 8, 27), ["kr"], str(tmp_path), processor=proc)
    assert len(proc.calls) == 4  # 2파티션 × 2회 — 스킵되지 않았다


def test_summary_reports_totals_and_elapsed(tmp_path):
    proc = FakeProcessor(topics_per_partition=4)
    out = run_backfill(
        date(2026, 8, 26), date(2026, 8, 28), ["kr", "us"], str(tmp_path), processor=proc
    )
    assert out["processed"] == 6
    assert out["topics"] == 24
    assert out["elapsed_seconds"] >= 0.0
    assert out["within_hour"] is True  # SC-007 1시간 목표


# ── 실제 파이프라인 관통 (인코더만 대역) ─────────────────────────


def test_backfill_over_real_partitions(tmp_path, monkeypatch):
    """FakeProcessor가 아니라 **실제 `process_partition`**으로 돈다.

    임베딩 모델(torch)만 가짜 인코더로 대체하고, 키워드·군집·매핑·Parquet 적재는
    실제 코드다. 백필 루프가 실제 파티션 처리와 맞물리는지 + `_SUCCESS` 재개가
    진짜로 동작하는지를 확인한다 (T047). 실모델 관통은 `data` 프로파일 숙제다.
    """
    import json
    from functools import partial
    from pathlib import Path

    import pyarrow as pa
    import pyarrow.parquet as pq

    from batch.run import process_partition
    from common.urlnorm import normalize
    from tests.test_run_partition import FakeEncoder, _macro_rows, generate

    warehouse = tmp_path / "wh"
    end, countries = "2026-08-28", ["kr", "us"]

    # Spark ETL 대역 — 목 JSONL을 raw/news 파티션으로
    mock = generate(tmp_path / "mock", days=2, end=end)
    dates = set()
    for country in countries:
        for jf in (mock / "news" / country).iterdir():
            rows = [json.loads(x) for x in jf.read_text(encoding="utf-8").splitlines() if x]
            for r in rows:
                r["article_key"] = normalize(r["url"])
                r["source_country"] = country
            part = warehouse / "raw" / "news" / f"country={country}" / f"date={jf.stem}"
            part.mkdir(parents=True, exist_ok=True)
            cols = ("article_key", "title", "summary", "source", "source_country",
                    "published_at", "lang", "tone", "entities", "ingest_source")
            pq.write_table(
                pa.Table.from_pylist([{k: r.get(k) for k in cols} for r in rows]),
                part / "part-0.parquet",
            )
            (part / "_SUCCESS").write_text("")
            dates.add(jf.stem)

    # 매크로는 CSV 경로로 (PG 없음)
    macro_csv = tmp_path / "macro.csv"
    macro_csv.write_text(
        "variable,obs_date,value,change_pct\n"
        + "".join(
            f"{r['variable']},{r['obs_date']},1.0,{r['change_pct']}\n"
            for r in _macro_rows(date.fromisoformat(end))
        ),
        encoding="utf-8",
    )

    dict_dir = str(Path(__file__).parents[1] / "dictionaries")
    real = partial(process_partition, encoder=FakeEncoder())
    from_d, to_d = min(map(date.fromisoformat, dates)), date.fromisoformat(end)

    first = run_backfill(
        from_d, to_d, countries, str(warehouse), dict_dir, str(macro_csv),
        mock=True, processor=real,
    )
    assert first["processed"] == len(dates) * len(countries)
    assert first["topics"] > 0, "실제 파이프라인이 토픽을 하나도 못 만들었다"

    # 산출물이 파티션에 남았다
    for country in countries:
        for d in dates:
            assert (warehouse / "topics" / f"country={country}" / f"date={d}" / "_SUCCESS").exists()

    # 재실행 — 전부 스킵, 처리 0 (SC-007 중복 0)
    second = run_backfill(
        from_d, to_d, countries, str(warehouse), dict_dir, str(macro_csv),
        mock=True, processor=real,
    )
    assert second["processed"] == 0
    assert second["skipped"] == len(dates) * len(countries)
    assert second["topics"] == 0
