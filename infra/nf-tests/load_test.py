"""008 US5 AC3·AC4 — 주문 동시 제출과 랭킹 조회 폭주 (FR-022 시나리오 3·4).

## 세션이 필요하고, 왜 그것을 우회하지 않는가

`/api/orders`는 로그인 세션을 요구한다(구글 OAuth2, 헌법 VII). 스크립트로
로그인할 방법은 없다. Redis에 Spring Session을 위조하거나 테스트 전용 로그인 경로를 만드는
방법도 있지만, 둘 다 인증을 우회하는 것이라 하지 않는다.

`/api/ranking`은 2026-09-08부터 비로그인도 200이다(004 FR-005 개정). 그래도 AC4는 쿠키를
그대로 요구한다 — 로그인 조회가 자기 행 자가 복구와 라이벌 집합까지 타고, 그 두 조회가
응답 시간의 일부다. 비로그인으로 재면 더 가벼운 경로를 재고 p95를 낙관하게 된다.

대신 **사람이 브라우저에서 로그인해 얻은 쿠키를 환경 변수로 받는다.** 없으면 그 시나리오만
건너뛰고 이유를 남긴다 — 조용히 0건으로 통과시키지 않는다.

    NF_SESSION_COOKIE='SESSION=...' python3 load_test.py

## POST는 CSRF 토큰도 필요하다

Spring Security가 `XSRF-TOKEN` 쿠키를 내려 주고 `X-XSRF-TOKEN` 헤더로 되돌려받는다.
브라우저가 하는 것과 같은 절차를 그대로 밟는다 — GET 한 번으로 토큰을 받아 POST에 싣는다.
이것은 우회가 아니라 규약을 지키는 것이다.

## AC3이 장 시간에만 성립하는 이유

주문은 장이 닫혀 있으면 `MARKET_CLOSED`로 즉시 거절된다(003 계약). 거절된 요청은 DB 쓰기를
만들지 않으므로, 시나리오가 재려는 "쓰기 부하가 읽기 지연에 주는 영향"을 재지 못한다.
그래서 장이 닫혀 있으면 AC3을 건너뛰고 그 사실을 기록한다.

실행: python3 load_test.py [--scenario ac3|ac4|both] [--rps 200] [--seconds 10]
"""

from __future__ import annotations

import argparse
import http.cookiejar
import json
import ssl
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
import harness  # noqa: E402

_CTX = ssl.create_default_context()
_CTX.check_hostname = False
_CTX.verify_mode = ssl.CERT_NONE


def csrf_token(base: str, cookie: str) -> tuple[str, str]:
    """GET 한 번으로 XSRF-TOKEN을 받아 (토큰, 합친 쿠키)를 준다."""
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(
        urllib.request.HTTPCookieProcessor(jar),
        urllib.request.HTTPSHandler(context=_CTX))
    req = urllib.request.Request(base + "/api/auth/me", headers={"Cookie": cookie})
    with opener.open(req, timeout=15) as r:
        r.read()
    token = ""
    extra = []
    for c in jar:
        extra.append("%s=%s" % (c.name, c.value))
        if c.name.upper() == "XSRF-TOKEN":
            token = c.value
    merged = cookie if not extra else cookie + "; " + "; ".join(extra)
    return token, merged


def post(url: str, body: dict, cookie: str, token: str,
         timeout: float = 15.0) -> tuple[int, str]:
    data = json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, method="POST", headers={
        "Content-Type": "application/json",
        "Cookie": cookie,
        "X-XSRF-TOKEN": token,
    })
    # 본문을 자르지 않는다. 200자로 자르면 프리뷰 JSON이 깨져 파싱이 실패하고,
    # place_order가 확정 단계에 가지 못한 채 프리뷰의 200을 성공으로 되돌린다 —
    # 2026-09-03 AC3 첫 실행에서 "주문 100건 전부 200"이 그렇게 나왔고 실제 주문은 0건이었다.
    # 자르는 것은 출력하는 자리에서만 한다.
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_CTX) as r:
            return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()
    except Exception as e:
        return 0, type(e).__name__


# 계약(001 openapi): side는 소문자 enum(buy|sell). 확정은 프리뷰가 발급한
# clientOrderId와 확인 4항목(saw)을 함께 보내야 한다 — 화면의 확인 다이얼로그가 그 자리다.
ORDER_BASE = {"companyId": 1, "side": "buy", "qty": 1}
# --company-id로 덮는다. 100건이 잔액 안에 들어야 "동시 제출"이 실제 쓰기가 된다.

SAW = {"news": True, "chart": True, "volume": True, "fin": True}


def preview(base: str, cookie: str, token: str) -> tuple[int, str]:
    return post(base + "/api/orders/preview", dict(ORDER_BASE), cookie, token)


def place_order(base: str, cookie: str, token: str) -> tuple[int, str]:
    """프리뷰 → 확정. 실패하면 그 지점의 코드를 그대로 돌려준다."""
    code, body = preview(base, cookie, token)
    if code != 200:
        return code, "preview: " + body
    try:
        cid = json.loads(body).get("clientOrderId")
    except ValueError:
        return code, "preview 응답이 JSON이 아니다: " + body[:80]
    if not cid:
        return 0, "preview에 clientOrderId가 없다: " + body[:80]
    return post(base + "/api/orders",
                {**ORDER_BASE, "clientOrderId": cid, "saw": SAW}, cookie, token)


def preflight(base: str, cookie: str) -> tuple[bool, str]:
    """프리뷰 한 번으로 주문을 시도할 수 있는 상태인지 본다. 상태를 바꾸지 않는다.

    판정은 **HTTP 코드**로 한다 — 장중 200, 장외 `409 MARKET_CLOSED`. 2026-09-03
    US 개장 경계에서 22:29에 409, 22:30에 200으로 바뀌는 것을 관측했다.

    응답 본문의 `marketInfo`를 읽으려던 첫 판을 버렸다. 그것은 상태 플래그가 아니라
    **안내 문구 배열**이다(["한국시간 밤 22:30–05:00에 거래됩니다", ...]) — dict로
    다루면 `AttributeError`로 죽고, 죽지 않게 고쳐도 장 상태를 알려주지 않는다.
    """
    token, merged = csrf_token(base, cookie)
    code, body = post(base + "/api/orders/preview", dict(ORDER_BASE), merged, token)
    if code != 200:
        return False, "프리뷰 HTTP %d %s" % (code, body[:160])
    try:
        d = json.loads(body)
    except ValueError:
        return False, "프리뷰 응답이 JSON이 아니다: %s" % body[:160]
    return True, "%s %s %s주 · 예상 결제 %s원" % (
        d.get("company", {}).get("code"), d.get("side"), d.get("qty"), d.get("settleKrw"))


def ac4(base: str, cookie: str, rps: int, seconds: int, url: str = "") -> harness.Result:
    """랭킹 조회 초당 rps건, p95 100ms 이내. 조회뿐이라 상태를 바꾸지 않는다.

    연결을 재사용한다. 매 요청 TLS 핸드셰이크를 하면 서버가 아니라 클라이언트를 재게 된다 —
    첫 측정에서 p95 3.4초가 그렇게 나왔다.
    """
    # url을 주면 그것을 잰다 — 컨테이너 안에서 `http://backend-blue:8080/api/ranking`을
    # 직접 때리면 TLS·공인망 왕복을 빼고 백엔드 처리 시간만 남는다. FR-021의 100ms가
    # 어느 쪽을 말하는지 문구로는 알 수 없어 둘을 따로 재고 함께 기록한다.
    return harness.run_rps_keepalive(url or (base + "/api/ranking"), rps, seconds, cookie,
                                     "AC4 랭킹 조회")


def ac3(base: str, cookie: str, orders: int, read_samples: int) -> dict:
    """주문 orders건을 동시에 던지고, 그 시간대의 조회 p95를 평시와 비교한다."""
    token, merged = csrf_token(base, cookie)

    baseline = harness.run_load_keepalive(base + "/api/companies", read_samples, 4,
                                          merged, "AC3 조회 평시")
    harness.emit("AC3 조회 — 평시", {
        "요청": baseline.n, "p50(ms)": "%.1f" % baseline.p50,
        "p95(ms)": "%.1f" % baseline.p95,
    })

    codes: dict[int, int] = {}
    read_under: harness.Result | None = None
    with ThreadPoolExecutor(max_workers=orders + 4) as pool:
        order_futs = [
            pool.submit(place_order, base, merged, token)
            for _ in range(orders)
        ]
        read_fut = pool.submit(harness.run_load_keepalive, base + "/api/companies",
                               read_samples, 4, merged, "AC3 조회 부하중")
        reasons: dict[str, int] = {}
        for f in order_futs:
            code, body = f.result()
            codes[code] = codes.get(code, 0) + 1
            # 201 신규 체결 · 200 중복 도착(계약). 그 밖은 거절이다.
            if code not in (200, 201):
                key = body[:60]
                reasons[key] = reasons.get(key, 0) + 1
        read_under = read_fut.result()

    harness.emit("AC3 조회 — 주문 부하중", {
        "요청": read_under.n, "p50(ms)": "%.1f" % read_under.p50,
        "p95(ms)": "%.1f" % read_under.p95,
        "주문 응답": ", ".join("%d×%d" % (c, n) for c, n in sorted(codes.items())),
    })

    placed = codes.get(201, 0) + codes.get(200, 0)
    closed = sum(n for c, n in codes.items() if c == 409)
    degrade = ((read_under.p95 / baseline.p95 - 1) * 100) if baseline.p95 else float("nan")
    if placed == 0:
        # 하나도 들어가지 않았으면 쓰기 부하가 없었다는 뜻이다 — 지연 비교는 의미가 없다.
        verdict = "SKIP — 주문 0건 체결(장 마감 %d건)" % closed
    else:
        verdict = "PASS" if degrade < 20 else "FAIL"
    return {
        "orders_placed": placed,
        "baseline_p95_ms": round(baseline.p95, 1),
        "under_load_p95_ms": round(read_under.p95, 1),
        "degradation_pct": round(degrade, 1),
        "order_codes": {str(k): v for k, v in codes.items()},
        "order_reject_reasons": {k[:80]: v for k, v in reasons.items()},
        "verdict": verdict,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=harness.env("NF_BASE_URL", "https://j15e103.p.ssafy.io"))
    ap.add_argument("--scenario", default="both", choices=["ac3", "ac4", "both"])
    ap.add_argument("--rps", type=int, default=200)
    ap.add_argument("--seconds", type=int, default=10)
    ap.add_argument("--orders", type=int, default=100)
    ap.add_argument("--read-samples", type=int, default=60)
    ap.add_argument("--side", default="buy", choices=("buy", "sell"),
                    help="쓰기 부하의 방향. 매도도 지갑·보유·주문을 같은 모양으로 "
                         "건드리므로 부하는 같고, 매수로 만든 보유를 되돌릴 수 있다")
    ap.add_argument("--company-id", type=int, default=0,
                    help="주문 대상 종목. 잔액 안에 드는 저가 종목을 고른다")
    ap.add_argument("--ranking-url", default="",
                    help="AC4가 때릴 주소를 직접 지정(예: http://backend-blue:8080/api/ranking)")
    args = ap.parse_args()

    ORDER_BASE["side"] = args.side
    if args.company_id:
        ORDER_BASE["companyId"] = args.company_id

    cookie = harness.env("NF_SESSION_COOKIE")
    if not cookie:
        print("NF_SESSION_COOKIE 가 없다 — AC3·AC4는 로그인 세션을 요구한다.")
        print("브라우저에서 로그인해 SESSION 쿠키를 얻어 넘긴다:")
        print("  NF_SESSION_COOKIE='SESSION=...' python3 load_test.py")
        print("NFJSON " + json.dumps({
            "scenario": "AC3·AC4", "verdict": "SKIP — 세션 없음",
        }, ensure_ascii=False))
        return 2

    out: dict = {}

    if args.scenario in ("ac4", "both"):
        res = ac4(args.base, cookie, args.rps, args.seconds, args.ranking_url)
        harness.emit("AC4 랭킹 조회 폭주", {
            "목표": "초당 %d건, p95 100ms 이내" % args.rps,
            "요청": res.n, "성공률": "%.1f%%" % (res.success_rate * 100),
            "p50(ms)": "%.1f" % res.p50, "p95(ms)": "%.1f" % res.p95,
            "오류": res.errors() or "없음",
            "판정": "PASS" if (res.p95 <= 100 and res.success_rate > 0.99) else "FAIL",
        })
        out["ac4"] = {
            "url": args.ranking_url or (args.base + "/api/ranking"),
            "rps": args.rps, "requests": res.n,
            "success_pct": round(res.success_rate * 100, 1),
            "p50_ms": round(res.p50, 1), "p95_ms": round(res.p95, 1),
            "target_ms": 100,
            "verdict": "PASS" if (res.p95 <= 100 and res.success_rate > 0.99) else "FAIL",
        }

    if args.scenario in ("ac3", "both"):
        ok, why = preflight(args.base, cookie)
        print("\n프리뷰 확인: %s" % why)
        if not ok:
            print("  주문을 시도할 수 없는 상태다 — AC3을 건너뛴다.")
            out["ac3"] = {"verdict": "SKIP — 프리뷰 실패", "reason": why}
        else:
            out["ac3"] = ac3(args.base, cookie, args.orders, args.read_samples)

    print("NFJSON " + json.dumps({"scenario": "AC3·AC4", **out}, ensure_ascii=False))
    verdicts = [v.get("verdict", "") for v in out.values() if isinstance(v, dict)]
    return 0 if all(v.startswith(("PASS", "SKIP")) for v in verdicts) else 1


if __name__ == "__main__":
    sys.exit(main())
