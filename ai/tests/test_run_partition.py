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


def _syndicated(articles: list[dict]) -> list[dict]:
    """첫 기사를 다른 매체가 재게재한 것처럼 사본 둘을 붙인다.

    실제 신디케이션과 같은 모양이다 — 제목은 글자까지 같고 URL과 매체와 톤만 다르다.

    사본의 키를 **원본 키에 접미를 붙여** 만든다. 사본은 published_at을 원본에서 물려받아
    시각이 같으므로 대표가 키의 사전 순서로 갈리는데, 접미를 붙이면 원본 키가 진부분
    문자열이 되어 항상 더 작다. 그래서 목 데이터의 호스트 이름이 무엇이든 원본이 대표가
    된다 — 고정된 호스트 문자열을 쓰면 목 URL이 바뀔 때 결과가 조용히 뒤집힌다.
    """
    original = articles[0]
    copies = [
        {**original,
         "article_key": original["article_key"] + f"-copy{i}",
         "source": f"syndicator{i}.example",
         "tone": (original.get("tone") or 0.0) + 0.2 * i}
        for i in (1, 2)
    ]
    return list(articles) + copies


def test_syndicated_copies_do_not_inflate_doc_counts(articles, dicts):
    """S15P21E103-165 — **이 단언이 그 결함을 지킨다.**

    같은 기사가 세 매체로 들어와도 키워드 일별 문서 수(FR-012)는 늘지 않아야 한다.
    이 값이 006 검색의 추이 막대가 그리는 `keyword_daily`라, 부풀면 신디케이션이 많은 날
    막대가 실제보다 높이 선다.

    병합을 걷어내면 사본이 실린 기사의 키워드가 3배로 세어져 이 단언이 깨진다.
    """
    args = (_macro_rows(OCCURRED), {"rate": 0.03}, dicts, set(), OCCURRED)
    _, plain, _ = run_partition(articles, *args, FakeEncoder())
    _, with_copies, _ = run_partition(_syndicated(articles), *args, FakeEncoder())

    assert plain, "비교가 성립하려면 원본 쪽에 키워드가 있어야 한다"
    assert with_copies == plain


def test_syndicated_copies_do_not_enter_topic_evidence(articles, dicts):
    """근거 기사 목록에도 사본이 들어가지 않는다 — 화면의 `N건`이 실제 기사 수여야 한다."""
    args = (_macro_rows(OCCURRED), {"rate": 0.03}, dicts, set(), OCCURRED)
    topics, _, _ = run_partition(_syndicated(articles), *args, FakeEncoder())

    keys = [k for t in topics for k in t["article_keys"]]
    assert keys, "군집이 하나도 안 나왔다"
    assert not [k for k in keys if "-copy" in k], (
        "사본이 근거 기사로 남았다 — 대표는 원본 URL이어야 한다"
    )


def test_syndication_does_not_change_the_topics(articles, dicts):
    """사본을 붙여도 산출 토픽이 같다.

    병합이 사본만 걷어내는지 확인하는 단언이다. 토픽 구성이 달라지면 병합이 원본 기사까지
    건드렸다는 뜻이다 — 제목이 우연히 겹치는 원본이 있었다는 신호이기도 하다.
    """
    args = (_macro_rows(OCCURRED), {"rate": 0.03}, dicts, set(), OCCURRED)
    plain, _, _ = run_partition(articles, *args, FakeEncoder())
    with_copies, _, _ = run_partition(_syndicated(articles), *args, FakeEncoder())

    assert [t["cluster_id"] for t in with_copies] == [t["cluster_id"] for t in plain]


# ── S15P21E103-182 — 간접 경로 배선 ──────────────────────────────────────


def _row(key: str, title: str, summary: str, hour: int) -> dict:
    return {
        "article_key": f"https://{key}",
        "url": f"https://{key}",
        "title": title,
        "summary": summary,
        "source": key.split("/")[0],
        "published_at": f"{OCCURRED}T{hour:02d}:00:00+00:00",
        "lang": "ko",
        "tone": 0.0,
        "entities": ["KIA"] if "kbo" in key else [],
        "source_country": "kr",
    }


SPORTS_KEYS = [f"https://sports.example/kbo/{i}" for i in range(6)]


def _sports_partition() -> list[dict]:
    """야구 기사 6건 + 서로 무관한 채움 기사 4건.

    야구 기사는 전부 `달러`를 품고 있어 걸러 내지 않으면 fx 게이트가 열리고, `KBO`는
    strong 거부어다. 채움 기사는 **둘째 군집**이 되도록 다른 방향에 촘촘히 놓는다 —
    sklearn HDBSCAN은 기본값(`allow_single_cluster=False`)에서 군집이 하나뿐이면 전부
    잡음으로 돌려준다. 점이 전부 같은 자리여도 군집을 만들지 않는다.
    """
    sports = [
        _row(f"sports.example/kbo/{i}",
             f"KBO 외국인 선수 계약 {i}호, {100 + i}만 달러에 체결",
             "구단이 새 외국인 선수와 계약했다", hour=1 + i)
        for i in range(6)
    ]
    filler = [
        _row(f"filler{i}.example/{i}", f"채움 기사 {i}", f"서로 무관한 내용 {i}", hour=12 + i)
        for i in range(4)
    ]
    return sports + filler


class _TwoClusterEncoder:
    """야구 기사는 한 방향 근처에, 채움 기사는 반대편 한 방향 근처에 살짝 흩어 놓는다."""

    def encode(self, texts, batch_size=64, normalize_embeddings=True, show_progress_bar=False):
        import math

        out = []
        for i, text in enumerate(texts):
            base = 0.0 if "kbo" in text.lower() else math.pi
            angle = base + 0.02 * i
            out.append([math.cos(angle), math.sin(angle)])
        return out


def _sports_topic(topics: list[dict]) -> dict:
    """야구 6건**만으로** 이뤄진 토픽. 일부가 잡음으로 빠지거나 채움 기사가 후병합되면
    테스트가 설명하는 상황이 아니므로 여기서 멈춘다(코드리뷰 8회차)."""
    hits = [t for t in topics if set(t["article_keys"]) & set(SPORTS_KEYS)]
    assert len(hits) == 1, "야구 기사가 군집 하나로 묶여야 이 테스트가 의미를 갖는다"
    assert set(hits[0]["article_keys"]) == set(SPORTS_KEYS), hits[0]["article_keys"]
    return hits[0]


def test_an_all_sports_cluster_gets_no_label_end_to_end(dicts, monkeypatch):
    """**`run.py`의 배선을 지킨다** (코드리뷰 7회차 2026-09-09).

    `texts_for_indirect`를 직접 부르는 단위 테스트는 `run.py`가 그 함수를 안 써도
    통과한다. 그래서 `run_partition`을 끝까지 돌린다 — 환율이 크게 움직인 날, 야구
    기사만으로 이뤄진 군집에 라벨이 하나도 없어야 한다.

    두 번째 단언이 이 테스트에 이가 있다는 것을 보인다: 걸러 내지 않으면 같은 입력에
    간접 라벨이 붙는다. `run.py`가 원문을 그대로 넘기도록 되돌리면 첫 단언이 깨진다.
    """
    from batch import mapping

    args = ([], {"fx": 3.0}, dicts, set(), OCCURRED, _TwoClusterEncoder())

    topics, _, _ = run_partition(_sports_partition(), *args)
    topic = _sports_topic(topics)
    assert topic["industry_labels"] == [], topic["industry_labels"]
    assert topic["companies"] == []

    # 걸러 내는 것을 끄면 붙는다 — 배선이 실제로 결과를 바꾼다는 증거
    monkeypatch.setattr(
        mapping, "texts_for_indirect",
        lambda arts, _dicts: [f"{a.get('title', '')} {a.get('summary', '')}" for a in arts],
    )
    topics, _, _ = run_partition(_sports_partition(), *args)
    topic = _sports_topic(topics)
    assert any(label["impact"] == "indirect" for label in topic["industry_labels"]), (
        "걸러 내지 않아도 라벨이 없다면 이 테스트는 아무것도 지키지 못한다"
    )
