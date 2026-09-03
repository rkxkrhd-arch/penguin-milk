"""008 US5 AC1 — 랭킹 자산 = 지갑 자산, 차이 0원 (FR-022 시나리오 1, NF-01).

## 왜 HTTP가 아니라 DB·Redis를 직접 보는가

시나리오는 "사용자 100명의 랭킹 자산과 지갑 자산이 같다"를 요구한다. HTTP로 재려면
사용자 100명의 로그인 세션이 필요하고, 구글 OAuth는 스크립트로 통과할 수 없다.
그런데 NF-01이 실제로 주장하는 것은 **두 저장소에 적힌 값이 같다**는 것이다 —
랭킹은 Redis `ranking:live` ZSET 점수로, 지갑은 PostgreSQL의 현금·보유로 결정된다.
그 둘을 같은 환율로 계산해 비교하면 화면을 거치지 않고도 같은 명제를 증명한다.
오히려 API를 거치면 캐시(`wallet:{userId}` TTL 5m)가 끼어 무엇을 비교했는지 흐려진다.

## 계산 규약 (001 FR-026 · research R-05)

    총 평가자산 = 현금 + Σ(수량 × 현재가 × 환율)

- 국내(KR) 환율은 1, 미국(US)은 `fx:usdkrw:last`의 rate. 헌법 III에 따라 환율은
  그 키를 **읽기만** 한다 — 여기서 따로 조회하지 않는다.
- 포지션별로 반올림하지 않는다. **합산 후 1회** HALF_UP(backend AssetValuationService와 동일).
  포지션마다 반올림하면 보유 종목 수만큼 오차가 누적돼 "차이 0원"이 깨진다.

## 값 형식

- `price:{mkt}:{code}` = `price|prevClose|asOfEpochSeconds` (001 공유 계약 ③)
- `fx:usdkrw:last`     = `rate|asOfEpochSeconds` (FxCacheWarmer)

실행: python3 nf01_fx_consistency.py [--project s15p21e103] [--tolerance 0]
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from decimal import ROUND_HALF_UP, Decimal


def psql(project: str, sql: str) -> list[list[str]]:
    """구분자를 탭으로 고정한다 — 종목명에 쉼표가 들어와도 컬럼이 밀리지 않는다."""
    out = subprocess.run(
        ["docker", "exec", "%s-postgres-1" % project, "psql",
         "-U", "penguinmilk", "-d", "penguinmilk", "-At", "-F", "\t", "-c", sql],
        capture_output=True, text=True, check=True).stdout
    return [line.split("\t") for line in out.strip().splitlines() if line.strip()]


def redis(project: str, *args: str) -> str:
    return subprocess.run(
        ["docker", "exec", "%s-redis-1" % project, "redis-cli", *args],
        capture_output=True, text=True, check=True).stdout.strip()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", default="s15p21e103")
    ap.add_argument("--tolerance", type=int, default=0,
                    help="허용 오차(원). 기본 0 — 시나리오가 '차이 0원'을 요구한다")
    args = ap.parse_args()
    p = args.project

    # ── 환율: 게이트가 유지하는 마지막 성공값을 읽기만 한다 ────────────────
    raw_fx = redis(p, "GET", "fx:usdkrw:last")
    if not raw_fx:
        print("!! fx:usdkrw:last 가 없다 — 환율 게이트가 한 번도 성공하지 않았다는 뜻이다.")
        print("   TTL 없는 키라 평상시에 사라지지 않는다(arch/infra.md §5). 먼저 그것을 본다.")
        return 2
    rate = Decimal(raw_fx.split("|")[0])

    # ── 랭킹: ZSET 점수 (004·007이 쓰는 곳) ────────────────────────────────
    flat = redis(p, "ZRANGE", "ranking:live", "0", "-1", "WITHSCORES").splitlines()
    ranking = {flat[i]: Decimal(flat[i + 1]) for i in range(0, len(flat) - 1, 2)}
    if not ranking:
        print("!! ranking:live 가 비어 있다 — 비교할 대상이 없다.")
        print("   004 RankingBoard나 007 stream-realtime이 한 번은 써야 한다.")
        return 2

    # ── 지갑: 현금 + 보유 ─────────────────────────────────────────────────
    # kind='live'만 본다. run_id가 붙은 백테스트 지갑(FR-023 2차 대비)은 랭킹 대상이 아니다.
    wallets = {row[0]: Decimal(row[1]) for row in psql(p, """
        select w.user_id::text, w.cash_krw::text
        from wallet w
        where w.kind = 'live' and w.run_id is null
    """)}
    positions: dict[str, list[tuple[str, str, Decimal]]] = {}
    for user_id, market, code, qty in psql(p, """
        select w.user_id::text, c.market, c.code, po.qty::text
        from position po
        join wallet w on w.id = po.wallet_id
        join company c on c.id = po.company_id
        where w.kind = 'live' and w.run_id is null and po.qty > 0
    """):
        positions.setdefault(user_id, []).append((market, code, Decimal(qty)))

    # ── 현재가: Redis에서 한 번에 ─────────────────────────────────────────
    # 키 이름의 시장 부분이 대문자다(`price:KR:005930`). Cushion `arch/infra.md §5`는
    # 소문자(`price:kr:{ticker}`)로 적혀 있어 문서와 구현이 어긋나 있다 —
    # 어느 쪽이 맞는지는 스펙 소관이라 여기서는 세 형태를 다 찾아보고 무엇으로 찾았는지
    # 보고한다. 한쪽만 보고 조용히 건너뛰면 "비교할 사용자가 없다"로 잘못 결론난다.
    needed = {(m, c) for rows in positions.values() for m, c, _ in rows}
    prices: dict[tuple[str, str], Decimal] = {}
    missing_price: set[tuple[str, str]] = set()
    key_forms: set[str] = set()
    for market, code in sorted(needed):
        for form, mkt in (("as-is", market), ("lower", market.lower()), ("upper", market.upper())):
            raw = redis(p, "GET", "price:%s:%s" % (mkt, code))
            if raw:
                prices[(market, code)] = Decimal(raw.split("|")[0])
                key_forms.add(form)
                break
        else:
            missing_price.add((market, code))

    # ── 대조 ──────────────────────────────────────────────────────────────
    rows = []
    mismatches = []
    skipped = []
    for user_id, score in sorted(ranking.items(), key=lambda kv: -kv[1]):
        if user_id not in wallets:
            skipped.append((user_id, "지갑 없음"))
            continue
        total = wallets[user_id]
        unpriced = False
        for market, code, qty in positions.get(user_id, []):
            px = prices.get((market, code))
            if px is None:
                unpriced = True
                break
            fx = Decimal(1) if market.upper() == "KR" else rate
            total += qty * px * fx
        if unpriced:
            # 현재가가 없으면 랭킹 쪽도 그 종목을 어떻게 셌는지 알 수 없다 — 비교 대상에서 뺀다.
            skipped.append((user_id, "현재가 없는 보유 종목"))
            continue
        expected = total.quantize(Decimal(1), rounding=ROUND_HALF_UP)
        diff = (score - expected).copy_abs()
        rows.append((user_id, expected, score, diff))
        if diff > args.tolerance:
            mismatches.append((user_id, expected, score, diff))

    # ── 보고 ──────────────────────────────────────────────────────────────
    print("USD/KRW 환율          %s (fx:usdkrw:last)" % rate)
    print("랭킹 ZSET 사용자      %d명" % len(ranking))
    print("비교한 사용자         %d명" % len(rows))
    print("비교 제외             %d명" % len(skipped))
    if key_forms:
        print("price 키 시장 표기    %s" % ", ".join(sorted(key_forms)))
    if missing_price:
        print("현재가 없는 종목      %s" % ", ".join("%s:%s" % mc for mc in sorted(missing_price)))
        print("  arch/infra.md §5는 price:*의 TTL을 60초로 적었지만 실제 SeedRunner는")
        print("  TTL 없이 쓴다(2026-09-03 실측 TTL=-1). 문서와 구현이 어긋나 있다.")
        print("  어느 쪽이든 007 stream-realtime이 값을 갱신하지 않으면(008 T054)")
        print("  현재가는 시드 시점에 멈춘 값이다.")
    if skipped:
        for user_id, why in skipped[:5]:
            print("  제외 user=%s (%s)" % (user_id, why))

    if rows:
        worst = max(rows, key=lambda r: r[3])
        print("최대 차이             %s원 (user=%s 랭킹 %s vs 지갑 %s)"
              % (worst[3], worst[0], worst[2], worst[1]))

    verdict = "PASS" if rows and not mismatches else ("FAIL" if mismatches else "측정 불가")
    print("판정                  %s (허용 오차 %d원)" % (verdict, args.tolerance))
    for user_id, expected, score, diff in mismatches[:10]:
        print("  불일치 user=%s 랭킹 %s · 지갑 %s · 차이 %s원" % (user_id, score, expected, diff))

    print("NFJSON " + json.dumps({
        "scenario": "AC1 환율 일관성 (NF-01)",
        "target": "랭킹 자산 = 지갑 자산, 차이 0원",
        "fx_rate": str(rate),
        "compared": len(rows),
        "skipped": len(skipped),
        "mismatches": len(mismatches),
        "max_diff_krw": str(max((r[3] for r in rows), default="n/a")),
        "verdict": verdict,
    }, ensure_ascii=False))

    if verdict == "FAIL":
        return 1
    if verdict == "측정 불가":
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
