"""T033·T036 — 파티션 관통과 멱등 (US1 Independent Test의 인프라 없는 부분).

목 기사 → 키워드 → 군집 → 대표 키워드 → 업종 매핑까지 한 번에 돌린다.
임베딩은 **결정적 가짜 인코더**를 주입한다 — 실모델 다운로드 없이 파이프라인 형태와
재현성을 검증하기 위해서다(실모델 관통은 data 프로파일 숙제).
"""

import hashlib
import sys
from datetime import date, timedelta
from pathlib import Path

import pytest

from batch.run import run_partition
from common import config
from common.dictionaries import load_dictionaries
from common.urlnorm import normalize

sys.path.insert(0, str(Path(__file__).parents[2] / "seed" / "pipeline"))
from generate_mock import generate  # noqa: E402

OCCURRED = date(2026, 8, 28)
DICT_DIR = Path(__file__).parents[1] / "dictionaries"


class FakeEncoder:
    """제목 해시로 방향을 정하는 결정적 인코더.

    같은 사건(제목 앞부분 공유)은 같은 방향 → 군집이 생긴다. 실모델의 의미 유사도를
    흉내내지는 않지만, 군집화·후병합·cluster_id·매핑의 배선을 검증하기엔 충분하다.
    """

    def encode(self, texts, batch_size=64, normalize_embeddings=True, show_progress_bar=False):
        out = []
        for text in texts:
            head = text.strip()[:12]
            seed = int(hashlib.sha256(head.encode("utf-8")).hexdigest()[:8], 16)
            angle = (seed % 360) * 3.14159265 / 180.0
            out.append([__import__("math").cos(angle), __import__("math").sin(angle)])
        return out


def _articles(out_root: Path, country: str = "us"):
    """generate_mock 산출 JSONL → ETL 이후 형태(article_key·source_country 부여)."""
    out_dir = generate(out_root / "mock", days=1, end=str(OCCURRED))
    path = out_dir / "news" / country / f"{OCCURRED}.jsonl"
    import json

    rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
    for row in rows:
        row["article_key"] = normalize(row["url"])
        row["source_country"] = country
    return rows


RAW_NEWS_COLS = ("article_key", "title", "summary", "source", "source_country",
                 "published_at", "lang", "tone", "entities", "ingest_source")


def write_raw_news_partitions(warehouse: Path, mock: Path, countries: list[str]) -> set[str]:
    """Spark ETL 대역 — generate_mock JSONL을 `raw/news` 파티션(+_SUCCESS)으로. 반환: 날짜 집합."""
    import json

    import pyarrow as pa
    import pyarrow.parquet as pq

    dates = set()
    for country in countries:
        for jf in (mock / "news" / country).iterdir():
            rows = [json.loads(x) for x in jf.read_text(encoding="utf-8").splitlines() if x]
            for r in rows:
                r["article_key"] = normalize(r["url"])
                r["source_country"] = country
            part = warehouse / "raw" / "news" / f"country={country}" / f"date={jf.stem}"
            part.mkdir(parents=True, exist_ok=True)
            pq.write_table(
                pa.Table.from_pylist([{k: r.get(k) for k in RAW_NEWS_COLS} for r in rows]),
                part / "part-0.parquet",
            )
            (part / "_SUCCESS").write_text("")
            dates.add(jf.stem)
    return dates


@pytest.fixture(scope="module")
def articles(tmp_path_factory):
    return _articles(tmp_path_factory.mktemp("run"))


@pytest.fixture(scope="module")
def dicts():
    return load_dictionaries(DICT_DIR)


def _macro_rows(target: date, sigma_days: int = 25):
    rows = []
    for i in range(sigma_days, 0, -1):
        rows.append(
            {"variable": "rate", "obs_date": target - timedelta(days=i), "change_pct": 0.01}
        )
    return rows


def test_partition_runs_end_to_end(articles, dicts):
    topics, doc_counts, aliases = run_partition(
        articles, _macro_rows(OCCURRED), {"rate": 0.03}, dicts, set(), OCCURRED, FakeEncoder()
    )
    assert topics, "군집이 하나도 안 나왔다 — 배선이 끊겼다"
    for topic in topics:
        assert len(topic["cluster_id"]) == 16
        assert topic["article_keys"], "근거 기사 0건 토픽은 나오면 안 된다 (SC-003)"
        assert len(topic["rep_keywords"]) <= config.TOP_KEYWORDS
    assert doc_counts, "키워드 일별 문서 수가 비었다 (FR-012)"


def test_rerun_is_deterministic(articles, dicts):
    """같은 입력·같은 시드 → 같은 산출물 (SC-008 · FR-028).

    cluster_id가 흔들리면 재실행마다 새 토픽이 생겨 제목 보존(FR-018)이 무너진다.
    """
    args = (articles, _macro_rows(OCCURRED), {"rate": 0.03}, dicts, set(), OCCURRED)
    first, _, _ = run_partition(*args, FakeEncoder())
    second, _, _ = run_partition(*args, FakeEncoder())
    assert [t["cluster_id"] for t in first] == [t["cluster_id"] for t in second]
    assert [t["industry_labels"] for t in first] == [t["industry_labels"] for t in second]


def test_labels_are_all_or_nothing(articles, dicts):
    """라벨 4필드는 전부 채워지거나 전부 비거나 — 001 schema CHECK와 같은 규약."""
    topics, _, _ = run_partition(
        articles, _macro_rows(OCCURRED), {"rate": 0.03}, dicts, set(), OCCURRED, FakeEncoder()
    )
    for topic in topics:
        for label in topic["industry_labels"]:
            filled = [label["industry"], label["direction"], label["impact"], label["confidence"]]
            assert all(v is not None for v in filled) or all(v is None for v in filled)
            if label["confidence"] is not None:
                assert 0.0 <= float(label["confidence"]) <= 1.0


def test_no_macro_move_yields_no_indirect(articles, dicts):
    """매크로가 안 움직인 날 간접 매핑 0건 (SC-005)."""
    topics, _, _ = run_partition(
        articles, _macro_rows(OCCURRED), {"rate": 0.0}, dicts, set(), OCCURRED, FakeEncoder()
    )
    impacts = [lb["impact"] for t in topics for lb in t["industry_labels"]]
    assert "indirect" not in impacts
