"""키워드 공출현 재계산 (T032 잔여, FR-012).

**파티션 단계가 아니라 전역 단계다.** `keyword_related`는 배치마다 전량 교체하므로
(`common.pg.replace_keyword_related`가 `DELETE FROM keyword_related`로 시작한다) 국가별
파티션 안에서 돌리면 **마지막 국가의 결과만 남는다.** 그래서 `batch.run`이 아니라 별도
진입점이다 — 5개국 파티션이 전부 끝난 뒤 하루 한 번 돈다.

`compute_keyword_related`는 T032에서 구현됐지만 **어디서도 호출되지 않고 있었다**
(2026-09-03 관통 검증에서 `keyword_related`가 0행으로 남아 드러났다). 006 키워드 검색이
이 테이블을 소비한다.

집계 범위는 **DB의 `topic_keyword` 전체**다. "토픽 5건 미만 등장 키워드 제외"라는 규약이
있어(범용어 페널티) 하루치만으로는 대부분 걸러진다 — 백필로 3개월이 쌓인 뒤에 의미가
생긴다. 하루치에서 0행이 나오는 것은 정상이다.

실행: python -m batch.related
"""

import argparse

from batch.persist import compute_keyword_related
from common import config, metrics, pg

LOG = metrics.setup_logging("batch-related")


def load_topic_keywords(cur) -> list[list[tuple[int, float]]]:
    """DB의 `topic_keyword` → 토픽별 [(keyword_id, weight)].

    `topic`은 다중 업종 토픽을 여러 행으로 갖지만 `topic_keyword`는 `topic_id`에 매달려
    있어 같은 군집이 업종 수만큼 중복 집계된다. **`cluster_id`로 묶어 한 번만 센다** —
    안 그러면 다중 업종 토픽의 키워드 쌍이 과대평가된다.
    """
    cur.execute(
        "SELECT t.cluster_id, tk.keyword_id, tk.weight "
        "FROM topic_keyword tk JOIN topic t ON t.id = tk.topic_id"
    )
    by_cluster: dict[str, dict[int, float]] = {}
    for cluster_id, keyword_id, weight in cur.fetchall():
        by_cluster.setdefault(cluster_id, {})[keyword_id] = float(weight)
    return [list(kws.items()) for kws in by_cluster.values()]


def run() -> dict:
    if not config.PG_DSN:
        raise SystemExit("PG_DSN 없음 — keyword_related는 DB 전체를 읽어 재계산한다")

    with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
        topic_keywords = load_topic_keywords(cur)
        rows = compute_keyword_related(topic_keywords)
        pg.replace_keyword_related(cur, rows)
        conn.commit()

    LOG.info(
        "공출현 재계산 — 군집 %d · 관계 %d행%s",
        len(topic_keywords), len(rows),
        " (0행은 하루치에서 정상 — 토픽 5건 미만 키워드는 제외된다)" if not rows else "",
    )
    # 지표 방출 없음 — 군집 수·관계 행수에 대응하는 메트릭이 data-model.md §4에 없다.
    # 값 없이 라벨만 밀던 호출을 지웠다: 빈 레지스트리 push는 방출이 아니라 그 job의
    # 지표를 지우는 동작이다(S15P21E103-210, `common/metrics.emit` 주석).
    return {"clusters": len(topic_keywords), "rows": len(rows)}


def main() -> int:
    argparse.ArgumentParser(description="키워드 공출현 전량 재계산 (FR-012)").parse_args()
    run()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
