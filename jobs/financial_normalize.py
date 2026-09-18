"""재무 정규화 잡 (T044, FR-021·022) — ai/collector/financial.py 순수 함수의 얇은 래퍼.

spark-submit --master yarn으로 제출되지만 Spark 세션은 만들지 않는다
(48종목 × 팩트 수백 행 — 분산이 낭비, plan "Spark 없이 테스트 가능하게 순수 함수 분리").

흐름: financial_fact + 태그 사전 → (metric,source) 첫 매칭 → 지표 7종 계산(결손 None)
→ financial_snapshot upsert. 업종 평균은 이 잡이 만들지 않는다 — 백엔드가 요청마다
financial_snapshot에서 같은 업종·시장 행을 읽어 IndustryMetricAverage로 계산한다.
(뷰 industry_metric_avg는 스키마에 남아 있지만 읽는 코드가 없다 — 시장을 가르지 않고
분모를 주지 못해 버렸다. 근거는 IndustryMetricAverage javadoc.)
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "ai"))  # 컨테이너 밖 실행 대비

import psycopg  # noqa: E402

from collector.financial import (  # noqa: E402
    compute_snapshot,
    load_financial_tags,
    load_stock_splits,
    resolve_facts,
    upsert_snapshot,
)
from common import config  # noqa: E402

DICTIONARIES = Path(__file__).resolve().parent.parent / "ai" / "dictionaries"
TAGS_CSV = DICTIONARIES / "financial_tags.csv"
# 공시된 주식수를 분할 소급이 반영된 종가와 같은 기준으로 올린다(S15P21E103-278). 여기는
# 오늘 값이라 대개 아무것도 곱하지 않지만, **분할 직후 아직 새 공시가 안 나온 동안**에는
# 마지막 공시가 분할 전 주식수라 PER·PBR이 그 배수만큼 틀린다.
SPLITS_CSV = DICTIONARIES / "stock_splits.csv"

SELECT_FACTS = (
    "SELECT metric, fiscal_period, value, disclosed_on FROM financial_fact WHERE company_id = %s"
)
# ponytail: 시세 = 최신 일봉 종가(같은 통화 — 환산 없음, 헌법 III) —
# Redis 현재가(001 price:{mkt}:{code} 계약) 결합은 후속(의존성 redis 추가 필요)
SELECT_PRICE = (
    "SELECT close_local FROM daily_price WHERE company_id = %s ORDER BY trade_date DESC LIMIT 1"
)


def main() -> int:
    tags = load_financial_tags(TAGS_CSV)  # 형식 위반이면 여기서 거절 (contracts/dictionaries.md)
    splits = load_stock_splits(SPLITS_CSV)
    n = 0
    with psycopg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
        cur.execute("SELECT id, market, code FROM company ORDER BY id")
        for company_id, market, code in cur.fetchall():
            cur.execute(SELECT_FACTS, (company_id,))
            raw = [
                dict(zip(("metric", "fiscal_period", "value", "disclosed_on"), r, strict=True))
                for r in cur.fetchall()
            ]
            cur.execute(SELECT_PRICE, (company_id,))
            row = cur.fetchone()
            price = row[0] if row else None  # 시세 없음 → PER·PBR만 None (FR-021)
            source = "edgar" if market == "US" else "dart"
            snap = compute_snapshot(
                resolve_facts(raw, tags, source), price, splits=splits.get((market, code))
            )
            upsert_snapshot(cur, company_id, snap)
            n += 1
    print(f"financial_normalize: {n} snapshots upserted")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
