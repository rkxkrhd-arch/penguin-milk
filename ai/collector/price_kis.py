"""KIS 시세 수집기 (T037, FR-001·024) — 국내·미국(15분 지연) → ingest.price.{kr,us}.

사용: python -m collector.price_kis [--interval 60] [--codes 005930,NVDA]

- 토큰: 24h 유효 — 만료 전 자동 재발급 (KIS /oauth2/tokenP).
- 초당 거래건수 한도(EGW00201) → 지수 백오프 재시도.
- 앱키(KIS_APP_KEY/KIS_APP_SECRET) 미발급이면 기동 거부 — 목 주입은
  `python -m collector.mock_price` (D0 결정 8). 실 호출 경로는 키 발급 후 검증한다.
- 종목 목록은 PG `company` 테이블(PG_DSN 없으면 --codes 필수).
- 환율 코드 없음 — 시세 원화 환산은 이 수집기의 일이 아니다(헌법 III).
"""

import argparse
import json
import logging
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta
from decimal import Decimal

from common import kafka, pg

log = logging.getLogger("price_kis")

BASE_URL = os.environ.get("KIS_BASE_URL", "https://openapi.koreainvestment.com:9443")
US_DELAY_SECONDS = 15 * 60  # 무료 시세 15분 지연 (FR-001) — asOf에 반영
RATE_LIMIT_CODE = "EGW00201"  # 초당 거래건수 초과
MAX_RETRIES = 5

# 해외 기간별시세(일봉). 1콜 100행 상한은 2026-09-03 실측 — BYMD로 과거 페이징한다.
OVERSEAS_DAILY_PATH = "/uapi/overseas-price/v1/quotations/dailyprice"
OVERSEAS_DAILY_TR_ID = "HHDFS76240000"


class KisClient:
    """토큰 수명 관리 + 한도 백오프. 실 호출은 앱키 발급 후 검증(미검증 경로)."""

    def __init__(self, app_key: str, app_secret: str):
        self.app_key = app_key
        self.app_secret = app_secret
        self._token: str | None = None
        self._token_expires_at = 0.0

    def _issue_token(self) -> None:
        body = json.dumps({
            "grant_type": "client_credentials",
            "appkey": self.app_key,
            "appsecret": self.app_secret,
        }).encode()
        request = urllib.request.Request(
            f"{BASE_URL}/oauth2/tokenP", data=body,
            headers={"Content-Type": "application/json"}, method="POST",
        )
        with urllib.request.urlopen(request, timeout=10) as response:
            data = json.loads(response.read())
        self._token = data["access_token"]
        # 24h 유효 — 만료 5분 전 재발급
        self._token_expires_at = time.time() + int(data.get("expires_in", 86400)) - 300
        log.info("KIS 토큰 발급, %ds 유효", int(data.get("expires_in", 86400)))

    def token(self) -> str:
        if self._token is None or time.time() >= self._token_expires_at:
            self._issue_token()
        return self._token

    def get(self, path: str, tr_id: str, params: dict) -> dict:
        """GET + 한도 지수 백오프. 401류는 토큰 재발급 1회."""
        url = f"{BASE_URL}{path}?{urllib.parse.urlencode(params)}"
        delay = 0.5
        for attempt in range(MAX_RETRIES):
            headers = {
                "authorization": f"Bearer {self.token()}",
                "appkey": self.app_key,
                "appsecret": self.app_secret,
                "tr_id": tr_id,
                "Content-Type": "application/json",
            }
            try:
                with urllib.request.urlopen(
                    urllib.request.Request(url, headers=headers), timeout=10
                ) as response:
                    data = json.loads(response.read())
            except urllib.error.HTTPError as e:
                if e.code in (401, 403):
                    self._token = None  # 다음 루프에서 재발급
                    data = None
                elif e.code == 429 or e.code >= 500:
                    data = None
                else:
                    raise
            if data is not None and data.get("msg_cd") != RATE_LIMIT_CODE:
                return data
            log.warning("KIS 재시도 %d/%d (%.1fs 대기)", attempt + 1, MAX_RETRIES, delay)
            time.sleep(delay)
            delay *= 2  # 지수 백오프
        raise RuntimeError(f"KIS 호출 실패 ({MAX_RETRIES}회): {path}")


def fetch_quote(client: KisClient, market: str, code: str) -> dict | None:
    """현재가 1건 → 메시지 페이로드. 값은 문자열 그대로(정밀도 보존)."""
    if market == "KR":
        data = client.get(
            "/uapi/domestic-stock/v1/quotations/inquire-price",
            tr_id="FHKST01010100",
            params={"FID_COND_MRKT_DIV_CODE": "J", "FID_INPUT_ISCD": code},
        )
        output = data.get("output") or {}
        price, diff = output.get("stck_prpr"), output.get("prdy_vrss")
        if not price:
            return None
        prev_close = str(Decimal(price) - Decimal(diff or "0"))
        as_of = int(time.time())
    else:
        output = {}
        # 거래소 코드는 종목별로 다르다 — 순서대로 시도 (실계약 후 company에 고정 검토)
        for exchange in os.environ.get("KIS_US_EXCHANGES", "NAS,NYS,AMS").split(","):
            data = client.get(
                "/uapi/overseas-price/v1/quotations/price",
                tr_id="HHDFS00000300",
                params={"AUTH": "", "EXCD": exchange, "SYMB": code},
            )
            output = data.get("output") or {}
            if output.get("last"):
                break
        price, prev_close = output.get("last"), output.get("base")
        if not price:
            return None
        as_of = int(time.time()) - US_DELAY_SECONDS  # 15분 지연 시세 (FR-024 기준 시각)
    return {"market": market, "code": code, "price": price, "prevClose": prev_close, "asOf": as_of}


def _overseas_exchanges() -> list[str]:
    """거래소 코드 후보. USO·GLD는 NYSE Arca 상장이고 KIS에서는 `AMS`다(2026-09-03 실측)."""
    return os.environ.get("KIS_US_EXCHANGES", "AMS,NAS,NYS").split(",")


def fetch_overseas_daily(
    client: KisClient, symbol: str, start: date, end: date
) -> list[tuple[date, float]]:
    """해외 종목 일봉 → [(날짜, 종가)] 오름차순, `start`~`end` 양끝 포함.

    1콜당 100행이라 `BYMD`(조회 기준일)를 과거로 밀며 페이징한다. 응답이 비거나 더
    과거로 가지 못하면(상장 이전) 멈춘다 — 무한 루프 방지.

    T065에서 매크로 원천으로 쓴다: ECOS 국제상품가격은 월별이 최소 단위라 유가·금값의
    간접 매핑이 월 1회만 발동했다. USO·GLD는 현물이 아니라 ETF지만, 우리가 쓰는 값은
    절대가가 아니라 **일간 변동률과 σ₂₀ 대비 크기**라 추종 오차가 판정에 들어오지 않는다.
    """
    exchange = None
    points: dict[date, float] = {}
    cursor = end

    while cursor >= start:
        rows: list[dict] = []
        for candidate in [exchange] if exchange else _overseas_exchanges():
            data = client.get(OVERSEAS_DAILY_PATH, OVERSEAS_DAILY_TR_ID, {
                "AUTH": "", "EXCD": candidate, "SYMB": symbol,
                "GUBN": "0", "BYMD": cursor.strftime("%Y%m%d"), "MODP": "1",
            })
            rows = data.get("output2") or []
            if rows:
                exchange = candidate  # 한 번 찾으면 이후 페이지는 그 거래소로만
                break
        if not rows:
            break

        oldest = cursor
        for row in rows:
            raw_date, raw_close = row.get("xymd"), row.get("clos")
            if not raw_date or not raw_close:
                continue
            try:
                observed = datetime.strptime(raw_date, "%Y%m%d").date()
            except ValueError:
                continue
            oldest = min(oldest, observed)
            if start <= observed <= end:
                points[observed] = float(raw_close)

        if oldest <= start:   # 요청 구간 시작을 지났다 — 더 받을 이유가 없다
            break
        if oldest >= cursor:  # 더 과거로 못 간다 — 상장 이전이거나 응답이 한 지점뿐
            break
        cursor = oldest - timedelta(days=1)

    return sorted(points.items())


def load_companies(codes_arg: str | None) -> list[tuple[str, str]]:
    """[(market, code)]. --codes 우선, 없으면 PG company 테이블."""
    if codes_arg:
        return [("KR" if c.isdigit() else "US", c) for c in codes_arg.split(",") if c]
    from common import config

    if not config.PG_DSN:
        raise SystemExit("--codes 또는 PG_DSN 필요")
    with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
        cur.execute("SELECT market, code FROM company ORDER BY market, code")
        return cur.fetchall()


def main() -> None:
    parser = argparse.ArgumentParser(description="KIS 시세 → ingest.price.{us,kr}")
    parser.add_argument("--interval", type=int, default=60, help="폴링 주기(초)")
    parser.add_argument("--codes", default=None, help="쉼표 구분 (기본: company 테이블 전체)")
    parser.add_argument("--once", action="store_true", help="1회 수집 후 종료")
    args = parser.parse_args()

    app_key, app_secret = os.environ.get("KIS_APP_KEY"), os.environ.get("KIS_APP_SECRET")
    if not app_key or not app_secret:
        raise SystemExit(
            "KIS_APP_KEY/KIS_APP_SECRET 없음 — 앱키 발급 전에는 목 시세를 쓴다: "
            "python -m collector.mock_price --code NVDA --price 130.00 (D0 결정 8)"
        )

    logging.basicConfig(level=logging.INFO)
    client = KisClient(app_key, app_secret)
    companies = load_companies(args.codes)
    producer = kafka.make_producer()

    while True:
        for market, code in companies:
            try:
                message = fetch_quote(client, market, code)
            except Exception:
                log.exception(
                    "시세 실패 %s:%s — 마지막 값 유지(FR-024), 다음 주기 재시도", market, code
                )
                continue
            if message is None:
                log.warning("시세 없음 %s:%s", market, code)
                continue
            channel = kafka.INGEST_PRICE_KR if market == "KR" else kafka.INGEST_PRICE_US
            kafka.produce_json(producer, channel, [json.dumps(message).encode()], key=code)
        if args.once:
            break
        time.sleep(args.interval)


if __name__ == "__main__":
    main()
