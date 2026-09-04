"""008 US5 AC6 — 장 개폐 경계에서 매매 가부가 정확히 전환되는가 (FR-022 시나리오 6).

## 경계는 기다려야만 볼 수 있다

시나리오는 "개장/마감 경계 시각 ±1분"을 요구한다. 그 순간이 아니면 전환을 관측할 수 없다.
그래서 이 스크립트는 두 가지를 나눠 한다.

1. **지금 판정이 맞는가** — `market_calendar`가 정한 개장·마감 시각과 현재 시각으로
   기대값을 계산하고, 백엔드가 실제로 그렇게 답하는지 대조한다. 이건 언제든 된다.
2. **다음 경계가 언제인가** — 그 시각을 출력한다. ±1분 관측은 그때 이 스크립트를
   `--watch`로 돌려 1분 간격으로 판정이 바뀌는 것을 본다.

## 판정의 진실은 캘린더다

`market:open:{market}`(TTL 60s) 캐시가 아니라 `market_calendar` 테이블이 기준이다.
캐시는 파생물이고 60초면 사라진다 — 실제로 지금 비어 있다. 캘린더와 백엔드 응답을
직접 맞춰 보는 편이 무엇이 틀렸는지 분명하다.

## 백엔드의 답을 어디서 읽는가

주문 프리뷰(`POST /api/orders/preview`)의 **HTTP 코드**가 매매 가부다 — 장중이면 200,
장외면 `409 MARKET_CLOSED`. 응답 본문의 `marketInfo`는 상태 플래그가 아니라 안내 문구
배열이므로("한국시간 밤 22:30–05:00에 거래됩니다" 따위) 판정에 쓰지 않는다. 프리뷰는
상태를 바꾸지 않아 반복해도 안전하다. 세션이 없으면 캘린더 대조까지만 한다.

실행: python3 market_boundary.py [--watch 3] [--interval 60]
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
import harness  # noqa: E402

KST = timezone(timedelta(hours=9))


def psql(project: str, sql: str) -> list[list[str]]:
    out = subprocess.run(
        ["docker", "exec", "%s-postgres-1" % project, "psql",
         "-U", "penguinmilk", "-d", "penguinmilk", "-At", "-F", "\t", "-c", sql],
        capture_output=True, text=True, check=True).stdout
    # `strip()`을 쓰면 안 된다 — 마지막 컬럼이 빈 문자열이면 끝의 탭까지 지워져
    # 컬럼 수가 줄고 언팩이 깨진다(2026-09-03에 open_at이 NULL인 행에서 걸렸다).
    return [ln.split("\t") for ln in out.split("\n") if ln.strip()]


def sessions(project: str) -> list[dict]:
    """오늘과 다음 거래일의 개장·마감 시각. 경계 계산에 둘 다 필요하다."""
    rows = psql(project, """
        select market, cal_date::text, is_trading_day::text,
               coalesce(open_at::text, ''), coalesce(close_at::text, '')
        from market_calendar
        where cal_date between current_date - 1 and current_date + 4
        order by market, cal_date
    """)
    out = []
    for market, cal_date, trading, open_at, close_at in rows:
        out.append({
            "market": market, "date": cal_date,
            # psql은 boolean을 t/f로 주지만 `::text` 캐스트는 true/false를 준다.
            # 처음에 "t"만 보고 모든 날을 비거래일로 읽었다(2026-09-03).
            "trading": trading.strip().lower() in ("t", "true", "yes", "1"),
            "open_at": open_at, "close_at": close_at,
        })
    return out


def parse_ts(s: str) -> datetime | None:
    if not s:
        return None
    # psql 출력은 `2026-09-03 09:00:00+09` 형태다. 오프셋 자리수를 맞춰 준다.
    s = s.strip()
    if len(s) >= 3 and (s[-3] in "+-"):
        s = s + ":00"
    try:
        return datetime.fromisoformat(s)
    except ValueError:
        return None


def expected_open(rows: list[dict], market: str, now: datetime) -> tuple[bool, str]:
    for r in rows:
        if r["market"] != market or r["date"] != now.astimezone(KST).date().isoformat():
            continue
        if not r["trading"]:
            return False, "%s %s 는 비거래일" % (market, r["date"])
        o, c = parse_ts(r["open_at"]), parse_ts(r["close_at"])
        if not o or not c:
            return False, "%s 개장·마감 시각이 비어 있다" % market
        inside = o <= now <= c
        return inside, "%s %s~%s (KST) 기준 %s" % (
            market, o.astimezone(KST).strftime("%H:%M"),
            c.astimezone(KST).strftime("%H:%M"),
            "장중" if inside else "장외")
    return False, "%s 오늘 캘린더 행이 없다" % market


def next_boundary(rows: list[dict], now: datetime) -> list[str]:
    out = []
    for r in rows:
        if not r["trading"]:
            continue
        for label, ts in (("개장", parse_ts(r["open_at"])), ("마감", parse_ts(r["close_at"]))):
            if ts and ts > now:
                out.append((ts, "%s %s %s (KST %s)" % (
                    r["market"], r["date"], label, ts.astimezone(KST).strftime("%H:%M"))))
    out.sort(key=lambda x: x[0])
    return [t for _, t in out[:4]]


def backend_says(base: str, cookie: str, company_id: int) -> tuple[str, str]:
    """프리뷰의 marketInfo를 읽는다. 세션이 없으면 ('세션 없음', '')."""
    if not cookie:
        return "세션 없음", ""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from load_test import csrf_token, post  # noqa: E402
    token, merged = csrf_token(base, cookie)
    code, body = post(base + "/api/orders/preview",
                      {"companyId": company_id, "side": "buy", "qty": 1}, merged, token)
    if code != 200:
        return "HTTP %d" % code, body[:120]
    try:
        info = json.loads(body).get("marketInfo") or {}
    except ValueError:
        return "파싱 실패", body[:120]
    if not info:
        # 프리뷰가 200이면 주문이 받아들여지는 상태다 — marketInfo 키 이름이 달라도
        # 그 사실은 바뀌지 않는다. 200 자체를 판정 근거로 쓴다.
        return "프리뷰 200(주문 가능)", ""
    return json.dumps(info, ensure_ascii=False), ""


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", default="s15p21e103")
    ap.add_argument("--base", default=harness.env("NF_BASE_URL", "https://j15e103.p.ssafy.io"))
    ap.add_argument("--watch", type=int, default=1, help="판정을 몇 번 볼지(경계 관측용)")
    ap.add_argument("--interval", type=int, default=60, help="관측 간격(초)")
    args = ap.parse_args()
    cookie = harness.env("NF_SESSION_COOKIE")

    rows = sessions(args.project)
    if not rows:
        print("!! market_calendar에 최근 행이 없다 — 007 collector.batch_daily가 채운다")
        return 2

    print("캘린더 %d행 (어제~+4일)" % len(rows))
    for r in rows[:6]:
        print("  %-3s %s trading=%s %s~%s"
              % (r["market"], r["date"], "예" if r["trading"] else "아니오",
                 r["open_at"][:16] or "-", r["close_at"][:16] or "-"))

    # 시장별 종목 하나를 뽑아 프리뷰 대상으로 쓴다.
    company = {m: cid for m, cid in
               (row for row in psql(args.project,
                "select distinct on (market) market, id::text from company order by market, id"))}

    observations = []
    for i in range(max(1, args.watch)):
        now = datetime.now(timezone.utc)
        print("\n[%s KST] 관측 %d/%d" % (now.astimezone(KST).strftime("%H:%M:%S"),
                                        i + 1, args.watch))
        for market in sorted(company):
            exp, why = expected_open(rows, market, now)
            says, extra = backend_says(args.base, cookie, int(company[market]))
            print("  %-3s 캘린더 기대: %-6s (%s)" % (market, "장중" if exp else "장외", why))
            print("      백엔드 응답: %s %s" % (says, extra))
            observations.append({"at": now.astimezone(KST).isoformat(), "market": market,
                                 "expected_open": exp, "backend": says})
        if i + 1 < args.watch:
            time.sleep(args.interval)

    print("\n다음 경계 (±1분 관측은 이 시각에 --watch 3 --interval 60 으로 돌린다)")
    for line in next_boundary(rows, datetime.now(timezone.utc)):
        print("  %s" % line)

    verdict = "기록" if not cookie else "부분 — 경계 시각 관측은 그 시각에 재실행 필요"
    print("NFJSON " + json.dumps({
        "scenario": "AC6 장 개폐 경계",
        "target": "개장/마감 경계 ±1분에 매매 가부가 정확히 전환",
        "calendar_rows": len(rows),
        "observations": observations,
        "next_boundaries": next_boundary(rows, datetime.now(timezone.utc)),
        "verdict": verdict,
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
