"""ai-batch 오케스트레이션 (T033, FR-026·027).

파티션(국가×날짜) 하나를 ①키워드 → ②임베딩 → ③군집·대표 키워드 → ④업종 매핑까지
관통시키고 topics Parquet과 PostgreSQL에 남긴다. LLM은 여기 없다(⑤는 report-generate).

멱등: 파티션에 `_SUCCESS`가 있으면 통째로 건너뛴다(common.partition_io). PG_DSN이
비어 있으면 DB 쓰기는 건너뛰고 로그만 남긴다(common.metrics의 PUSHGATEWAY_URL과 같은
패턴 — 로컬에 `data` 프로파일 없이도 Parquet 산출물까지는 검증 가능하게 한다).

실행: python -m batch.run --date 2026-08-28 --country us --warehouse /warehouse
"""

import argparse
import hashlib
import time
from collections import Counter
from datetime import date
from pathlib import Path

import pyarrow.parquet as pq
from pyarrow import fs as pafs

from batch import cluster as clustering
from batch import embed as embedding
from batch import keywords as kw
from batch import mapping, persist, syndication
from batch.rep_keywords import top_keywords
from common import config, metrics, pg
from common.dictionaries import load_dictionaries
from common.partition_io import is_complete, partition_path, resolve_fs
from quality import metrics as quality_metrics
from quality import qa

LOG = metrics.setup_logging("ai-batch")


def _read_raw_news(root: str, country: str, occurred_on: str) -> list[dict]:
    """`raw/news` Parquet 파티션 전체(Spark ETL 산출, contracts/parquet-layout.md).

    `root`는 로컬 경로(개발·테스트) 또는 `webhdfs://`(pm — Spark ETL이 HDFS에 쓴다).
    로컬 `Path`로 읽으면 pm에서 `_SUCCESS`가 안 보여 조용히 빈 리스트를 반환한다
    (2026-09-06 백필에서 확인).
    """
    filesystem, base = resolve_fs(root)
    ppath = partition_path(base, "raw/news", country, occurred_on)
    if filesystem.get_file_info(f"{ppath}/_SUCCESS").type != pafs.FileType.File:
        return []
    return pq.read_table(ppath, filesystem=filesystem).to_pylist()


def _load_blacklist() -> set[str]:
    """`keyword_blacklist`(사람이 쓴다, FR-013). DB 미연결 시 빈 집합 — 배치는 계속 돈다."""
    if not config.PG_DSN:
        return set()
    with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
        cur.execute("SELECT term FROM keyword_blacklist")
        return {row[0] for row in cur.fetchall()}


def _load_macro_rows(pg_dsn: str, macro_csv: str | None) -> list[dict]:
    """`macro_daily`(PostgreSQL, collector-batch가 upsert)에서 읽는다.

    로컬 검증용 대체 경로 — PG_DSN이 없으면 `--macro-csv`(generate_mock.py 산출 형식:
    variable,obs_date,value,change_pct)를 읽는다. `data` 프로파일 없이도 σ 계산(T031)을
    확인할 수 있게 하기 위함이며, 실제 배포에서는 항상 PG를 쓴다.

    **`change_pct`가 NULL인 행은 버린다.** 각 변수의 첫 관측일은 직전 관측이 없어
    NULL이다(collector.batch_daily.with_change_pct의 규약). 목 CSV에는 NULL이 없어
    드러나지 않았고, 실 DB를 붙이자 `float(None)`에서 배치가 통째로 죽었다
    (2026-09-03 관통 검증). σ 계산과 당일 변동 모두 NULL을 쓸 수 없으니 버리는 것이
    맞다 — 0으로 채우면 "안 움직인 날"과 구별되지 않아 σ가 낮아진다.
    """
    if pg_dsn:
        with pg.connect(pg_dsn) as conn, conn.cursor() as cur:
            cur.execute(
                "SELECT variable, obs_date, change_pct FROM macro_daily "
                "WHERE change_pct IS NOT NULL"
            )
            return [
                {"variable": v, "obs_date": d, "change_pct": float(c)}
                for v, d, c in cur.fetchall()
            ]
    if macro_csv and Path(macro_csv).exists():
        import csv

        with open(macro_csv, encoding="utf-8") as f:
            return [
                {
                    "variable": row["variable"],
                    "obs_date": date.fromisoformat(row["obs_date"]),
                    "change_pct": float(row["change_pct"]),
                }
                for row in csv.DictReader(f)
                if (row.get("change_pct") or "").strip()  # 첫 관측일은 빈 칸
            ]
    return []


def params_hash() -> str:
    """이 실행의 임계·모델 스냅샷 해시(contracts/parquet-layout.md — 실행 조건 비교용)."""
    snapshot = (
        f"{config.DIRECT_MIN_RATIO}|{config.INDIRECT_MIN_CONF}|{config.CONF_K}|"
        f"{config.SIGMA_WINDOW}|{config.MIN_CLUSTER_SIZE}|{config.CLUSTER_SELECTION_METHOD}|"
        f"{config.MERGE_SIM_THRESHOLD}|"
        f"{config.TOP_KEYWORDS}|{config.CONTAM_DF_THRESHOLD}|{config.CONTAM_MIN_ARTICLES}|"
        f"{config.AMBIENT_DF_THRESHOLD}|{config.AMBIENT_MIN_ARTICLES}|"
        f"{config.MACRO_ASOF_MAX_LAG_DAYS}|"
        f"{config.RANDOM_SEED}|{config.EMBED_MODEL_ID}"
    )
    return hashlib.sha256(snapshot.encode()).hexdigest()[:16]


def run_partition(
    articles: list[dict],
    macro_rows: list[dict],
    moves: dict[str, float],
    dicts,
    blacklist: set[str],
    occurred_on: date,
    encoder=None,
    macro_asof: date | None = None,
) -> tuple[list[dict], dict[tuple[str, str], int], dict[tuple[str, str], str]]:
    """파티션 하나의 (토픽 목록, 키워드별 문서 수, 별칭). 저장·IO 없는 순수 계산 —
    테스트와 백필이 이걸 공유한다."""
    # 신디케이션 병합을 **가장 먼저** 한다 (S15P21E103-165). 아래 계산이 전부 기사 단위라
    # 사본이 남아 있으면 doc_counts·대표 키워드 가중·매핑 비율·노이즈 비율이 함께 부풀려진다.
    # 멱등이므로 process_partition이 이미 접어 둔 목록을 받아도 아무 일도 하지 않는다.
    articles, _ = syndication.merge_syndicated(articles)

    excluded = kw.media_excluded_entities(articles)
    # 파티션 전역에 퍼진 개체명 — 매체별 임계에 걸리지 않고 언급 비율 임계도 통과한다
    # (S15P21E103-205). 병합 후의 기사 목록으로 센다: 사본이 남아 있으면 기저율이 함께
    # 부풀어 정상 개체명까지 편재로 잡힌다.
    ambient = kw.ambient_entities(articles)

    # ① 키워드 후보 — 기사별 (정규화·블랙리스트·오염 제외 통과분)
    per_article: list[set[tuple[str, str]]] = []
    aliases: dict[tuple[str, str], str] = {}
    for art in articles:
        cands, alias = kw.extract_candidates(art, dicts, blacklist, excluded)
        per_article.append(cands)
        aliases.update(alias)

    # 키워드 일별 문서 수 — 기사 단위(clarify). 대표 키워드 채택 여부와 무관 (FR-012)
    doc_counts: Counter = Counter()
    term_lang: dict[str, str] = {}
    for cands in per_article:
        doc_counts.update(cands)
        for term, lang in cands:
            term_lang.setdefault(term, lang)

    if not articles:
        return [], dict(doc_counts), aliases

    # ② 임베딩 → 군집 (노이즈는 버린다)
    keys = [a["article_key"] for a in articles]
    vectors = embedding.embed_texts([embedding.article_text(a) for a in articles], encoder)
    groups = clustering.cluster_partition(keys, vectors)
    if not groups:
        return [], dict(doc_counts), aliases

    by_key = {a["article_key"]: a for a in articles}
    cand_by_key = dict(zip(keys, per_article, strict=True))

    # ③ 대표 키워드 — c-TF-IDF는 **파티션 안의 군집들** 기준
    cluster_tokens = [
        [t for k in member_keys for t, _ in cand_by_key[k]] for _, member_keys in groups
    ]
    reps = top_keywords(cluster_tokens)

    # ④ 업종 매핑 — 직접·간접 (직접이 우선, 오매핑이 원리적으로 불가능한 경로)
    # σ의 기준일은 **변동을 가져온 날**이다. `occurred_on`을 쓰면 그 변동 자체가 자기
    # σ 창 안에 들어가 정규화가 어긋난다(`moves_asof`가 그날 값이 아닐 수 있게 됐다).
    sigma_ref = macro_asof or occurred_on
    sigma = {v: mapping.sigma_asof(macro_rows, v, sigma_ref) for v in moves}
    hash_now = params_hash()
    topics = []
    for (cluster_id, member_keys), rep in zip(groups, reps, strict=True):
        members = [by_key[k] for k in member_keys]
        direct, companies = mapping.map_direct(members, dicts, excluded, ambient)
        # 간접 경로에도 스포츠 기사를 넣지 않는다 (S15P21E103-182). 직접 경로만 막으면
        # 야구 기사의 `달러`가 fx 게이트를 열어 같은 군집에 간접 라벨이 붙는다.
        indirect = mapping.map_indirect(
            mapping.texts_for_indirect(members, dicts),
            dicts.macro_keywords, dicts.sensitivity, moves, sigma,
        )
        industry_labels = [
            {
                "industry": industry, "confidence": round(ratio, 3),
                "direction": indirect.get(industry, ("mixed", 0.0))[0], "impact": "direct",
            }
            for industry, ratio in direct.items()
        ]
        labeled = {label["industry"] for label in industry_labels}
        industry_labels += [
            {"industry": industry, "direction": direction, "impact": "indirect",
             "confidence": round(conf, 3)}
            for industry, (direction, conf) in indirect.items()
            if industry not in labeled
        ]

        topics.append({
            "cluster_id": cluster_id,
            "article_keys": member_keys,
            "rep_keywords": [[t, round(w, 6)] for t, w in rep],
            "rep_keyword_langs": {t: term_lang.get(t, "ko") for t, _ in rep},
            "industry_labels": industry_labels,
            "companies": sorted(companies),
            "noise_count": len(articles) - sum(len(m) for _, m in groups),
            "params_hash": hash_now,
        })
    return topics, dict(doc_counts), aliases


def process_partition(
    country: str,
    date_str: str,
    warehouse: str,
    dictionaries_dir: str = "dictionaries",
    macro_csv: str | None = None,
    encoder=None,
) -> dict:
    """파티션 하나를 끝까지 처리하고 통계를 반환한다.

    백필(T046)이 이 함수를 파티션 루프로 감싸 재사용한다 — 백필에 군집·매핑 로직을
    복제하지 않기 위해 `main()`에서 분리했다. 반환값의 `skipped`가 True면 `_SUCCESS`가
    있어 아무것도 하지 않았다는 뜻이다(멱등, FR-027).

    `encoder`는 `run_partition`이 이미 갖고 있는 이음매를 그대로 통과시킨 것이다 —
    기본값 None이면 실제 임베딩 모델을 쓰고, 주입하면 모델(torch) 없이도 파이프라인
    전체를 돌릴 수 있다. 로컬 관통 검증(T047)이 이 경로를 쓴다.
    """
    started = time.time()
    if is_complete(warehouse, "topics", country, date_str):
        LOG.info(f"skip — _SUCCESS 있음: topics/{country}/{date_str}")
        return {"skipped": True, "topics": 0, "labeled": 0, "articles": 0, "seconds": 0.0}

    articles = _read_raw_news(warehouse, country, date_str)
    if not articles:
        LOG.info(f"입력 없음: raw/news/{country}/{date_str}")
        return {"skipped": False, "topics": 0, "labeled": 0, "articles": 0, "seconds": 0.0}

    # 신디케이션 병합 (S15P21E103-165). **여기서 접어야** 아래 세 곳이 같은 목록을 본다 —
    # news_by_key, 지표용 media_excluded_entities 재계산, qa.check_partition의 분모다.
    # run_partition 안에서만 접으면 이 함수는 원본 건수를 계속 보게 되고, 노이즈 비율의
    # 분모와 오염 제외 판정이 배치가 실제로 쓴 값과 조용히 어긋난다.
    articles, syndicated = syndication.merge_syndicated(articles)
    if syndicated:
        LOG.info(
            "신디케이션 병합 — %d건 접음 · 남은 기사 %d건 (제목 동일, FR-005 확장)",
            syndicated, len(articles),
        )

    macro_rows = _load_macro_rows(config.PG_DSN, macro_csv)
    occurred_on = date.fromisoformat(date_str)
    # 그날 값이 아니라 **그날까지 확정된 가장 최근 값**이다 — 이유는 `moves_asof`에 있다.
    # 백필처럼 그날 값이 있으면 그대로 그날 값이 나오므로 과거 재현은 바뀌지 않는다.
    moves, macro_asof = mapping.moves_asof(macro_rows, occurred_on)
    if not moves:
        LOG.info("매크로 없음: %s 기준 %d일 안에 확정 관측이 없어 간접 매핑을 건너뛴다",
                 date_str, config.MACRO_ASOF_MAX_LAG_DAYS)
    elif macro_asof != occurred_on:
        LOG.info("매크로 %s 기준 (%s 값은 아직 없다) — 변동 %s",
                 macro_asof, date_str, {k: round(v, 3) for k, v in moves.items()})

    dicts = load_dictionaries(dictionaries_dir)
    blacklist = _load_blacklist()
    topics, doc_counts, aliases = run_partition(
        articles, macro_rows, moves, dicts, blacklist, occurred_on, encoder, macro_asof
    )

    # **PG를 먼저, Parquet(+`_SUCCESS`)을 나중에.** `_SUCCESS`가 파티션 완료의 유일한
    # 진실이므로(FR-027) PG 적재 전에 쓰면 그 사이 실패했을 때 파티션은 "완료"인데 DB는
    # 비어 있고, 재실행은 스킵해 영구히 안 채워진다. 2026-09-03 관통에서 실제로 겪었다
    # (kr 파티션이 CheckViolation으로 죽었는데 `_SUCCESS`가 남아 재실행이 스킵했다).
    # 반대 순서의 실패는 안전하다 — upsert가 멱등이라 재실행이 PG를 다시 쓴다.
    if config.PG_DSN:
        news_by_key = {a["article_key"]: a for a in articles}
        with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
            for t in topics:
                topic_articles = [
                    {
                        "article_key": k, "title": news_by_key[k]["title"],
                        "source": news_by_key[k]["source"],
                        "source_country": news_by_key[k].get("source_country"),
                        "published_at": news_by_key[k]["published_at"],
                        "tone": news_by_key[k].get("tone"),
                    }
                    for k in t["article_keys"]
                ]
                persist.persist_topic(
                    cur,
                    cluster_id=t["cluster_id"], country_code=country,
                    occurred_on=occurred_on, industry_labels=t["industry_labels"],
                    articles=topic_articles,
                    rep_keywords=[
                        (term, w, t["rep_keyword_langs"].get(term, "ko"))
                        for term, w in t["rep_keywords"]
                    ],
                    companies=set(map(tuple, t["companies"])),
                )
            deleted = persist.delete_orphan_topics(
                cur, country, occurred_on, [t["cluster_id"] for t in topics]
            )
            LOG.info(
                "고아 topic 정리: %d건 삭제 — 0건이 정상(동일 구성 재실행, S15P21E103-130)",
                deleted,
            )
            persist.persist_aliases(cur, aliases)
            persist.persist_keyword_daily(cur, occurred_on, dict(doc_counts))
            conn.commit()
    else:
        LOG.info("PG_DSN 없음 — DB 쓰기 스킵(Parquet만 산출, 로컬 검증 모드)")

    persist.write_topics_parquet(warehouse, country, date_str, topics)

    # `noise_count`는 **파티션 단위 값**이 모든 토픽 행에 같이 실린 것이다
    # (contracts/parquet-layout.md, cluster.py). 합산하면 토픽 수만큼 곱해진다 —
    # 2026-09-03 관통에서 `노이즈 비율 509.1%`가 찍혀 드러났다(실제 63.6% × 8토픽).
    noise_total = topics[0]["noise_count"] if topics else len(articles)
    labeled = sum(1 for t in topics if t["industry_labels"])
    elapsed = time.time() - started

    # T051 — 배치 후 QA·품질 지표(FR-029·030). 위반은 배치를 세우지 않고 지표로 남긴다:
    # 세우면 그날 화면이 통째로 비고, 위반 대부분은 일부 토픽의 문제라 나머지는 살릴 수 있다.
    for topic in topics:
        topic.setdefault("country", country)
    # 오염 제외는 기사만의 순수 함수라 여기서 다시 계산해도 같은 값이다(지표용).
    excluded = kw.media_excluded_entities(articles)
    violations = qa.check_partition(topics, len(articles))
    coverage = quality_metrics.industry_coverage(topics)
    buckets = quality_metrics.mapping_confidence_buckets(topics)
    for violation in violations:
        LOG.info(f"QA 위반 [{violation.check}] {violation.cluster_id}: {violation.detail}")

    metrics.emit(
        "ai-batch",
        {
            metrics.BATCH_DURATION_SECONDS: elapsed,
            metrics.CLUSTER_NOISE_RATIO: (
                noise_total / len(articles) if articles else 0.0
            ),
            metrics.INDUSTRY_COVERAGE_RATIO: 1.0 - coverage["none"],
            metrics.COUNTRY_INDUSTRY_CELL_RATIO: (
                quality_metrics.country_industry_cell_ratio(topics)
            ),
            metrics.INDUSTRY_TERM_RETENTION_RATIO: (
                quality_metrics.industry_term_retention(topics)
            ),
            metrics.MEDIA_EXCLUDED_ENTITIES: sum(
                quality_metrics.media_excluded_counts(excluded).values()
            ),
            metrics.QA_VIOLATIONS: len(violations),
        },
        {"country": country, "date": date_str},
    )
    LOG.info(
        f"품질 — 커버리지 직접 {coverage['direct']:.0%}·간접 {coverage['indirect']:.0%}·"
        f"없음 {coverage['none']:.0%} · 확신분포 {buckets} · QA 위반 {len(violations)}건"
    )
    LOG.info(f"토픽 {len(topics)}건 (라벨 {labeled}건) → topics/{country}/{date_str}")
    return {
        "skipped": False,
        "topics": len(topics),
        "labeled": labeled,
        "articles": len(articles),
        "seconds": elapsed,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", required=True)
    ap.add_argument("--country", required=True)
    ap.add_argument("--warehouse", default=config.WAREHOUSE_ROOT)
    ap.add_argument("--dictionaries", default="dictionaries")
    ap.add_argument("--macro-csv", default=None, help="로컬 검증용 — PG_DSN 없을 때 대체")
    args = ap.parse_args()

    process_partition(
        args.country, args.date, args.warehouse, args.dictionaries, args.macro_csv
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
