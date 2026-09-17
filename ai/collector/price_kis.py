"""KIS 시세 수집기 (T037, FR-001·024) — 국내·미국(15분 지연) → ingest.price.{kr,us}.

사용: python -m collector.price_kis [--interval 60] [--codes 005930,NVDA]

- 토큰: 24h 유효 — 만료 전 자동 재발급 (KIS /oauth2/tokenP).
- 초당 거래건수 한도(EGW00201) → 호출 간 최소 간격으로 예방, 걸리면 지터 붙은 지수 백오프.
- 앱키(KIS_APP_KEY/KIS_APP_SECRET) 미발급이면 기동 거부 — 목 주입은
  `python -m collector.mock_price` (D0 결정 8). 현재가·일봉 실 호출은 2026-09-03 실키 검증 완료.
- 종목 목록은 PG `company` 테이블(PG_DSN 없으면 --codes 필수).
- 환율 코드 없음 — 시세 원화 환산은 이 수집기의 일이 아니다(헌법 III).
"""

import argparse
import hashlib
import json
import logging
import os
import random
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

from collector import kis_ws
from common import kafka, pg

log = logging.getLogger("price_kis")

BASE_URL = os.environ.get("KIS_BASE_URL", "https://openapi.koreainvestment.com:9443")
US_DELAY_SECONDS = 15 * 60  # 무료 시세 15분 지연 (FR-001) — asOf에 반영
RATE_LIMIT_CODE = "EGW00201"  # 초당 거래건수 초과
MAX_RETRIES = 5

# 초당 거래건수 한도는 **앱키 단위**이고 평균이 아니라 순간 속도로 걸린다(T078).
#
# 60초 주기로 48종목을 도는 루프는 평균 초당 0.8건이라 한도와 무관해 보이지만, 실제로는
# 응답이 오는 대로 곧바로 다음 호출을 던져 몇 초 안에 다 나간다. 미국 종목의 첫 주기는
# 거래소를 찾느라 종목당 최대 3콜이라 더 몰린다(`_US_EXCHANGE_CACHE`). pm에서 발행은
# 되면서 EGW00201이 섞여 나오던 것이 이 모양이다.
#
# 그래서 고칠 자리는 폴링 주기(`--interval`)나 종목 수가 아니라 **호출 사이 간격**이다.
# 주기를 늘리면 시세만 늦고 순간 속도는 그대로다. 0.2초 = 초당 5건이면 48종목 한 주기가
# 약 10초라 60초 안에 넉넉히 들고, 일봉 백필(종목당 1~2콜)도 눈에 띄게 느려지지 않는다.
MIN_CALL_INTERVAL = float(os.environ.get("KIS_MIN_CALL_INTERVAL", "0.2"))
# 간격을 둬도 다른 프로세스와 겹치면 한도에 닿는다 — 그때의 회복값.
RATE_LIMIT_BACKOFF = float(os.environ.get("KIS_RATE_LIMIT_BACKOFF", "0.5"))
RATE_LIMIT_MAX_WAIT = float(os.environ.get("KIS_RATE_LIMIT_MAX_WAIT", "8"))


def _retry_delay(attempt: int, retry_after: str | None = None) -> float:
    """재시도까지 기다릴 초. 서버가 `Retry-After`를 주면 그대로 따르고(상한만 건다),
    아니면 지수 백오프에 지터를 섞는다 — 지터가 재시도를 흩는 부분이다.

    <p><b>지터가 필요한 이유는 한도가 앱키 단위라서다.</b> 상시 수집기(`collector-price`)와
    일봉 백필(`batch_daily`)이 같은 키로 동시에 돌면 둘이 같은 순간에 EGW00201을 받는다.
    고정 백오프면 둘이 같은 시각에 다시 던져 또 같이 걸리고, 그 다음 시각에도 같이 걸린다.

    `report.run._retry_delay`와 같은 모양이지만(S15P21E103-157, MR !208) 그 함수를
    가져오지 않는다 — report는 LLM 키를 가진 유일한 패키지이고, 여기서 import하면
    헌법 IV 격리 검사(`tests/test_llm_isolation.py`)가 깨진다.
    """
    if retry_after:
        try:
            return min(float(retry_after), RATE_LIMIT_MAX_WAIT)
        except ValueError:
            pass  # HTTP-date 형식 — 지수 백오프로 넘어간다
    delay = min(RATE_LIMIT_BACKOFF * 2**attempt, RATE_LIMIT_MAX_WAIT)
    return delay * (1 + random.random())


# 읽기 타임아웃은 **쓰는 쪽마다 다르다.**
#
# 상시 수집기(`main`)는 60초 주기로 48종목을 순서대로 돈다. 한 종목을 오래 붙잡으면
# 나머지 47종목의 시세까지 함께 늦는다 — 여기서는 빨리 포기하고 다음 주기에 다시 받는
# 편이 낫다(`fetch_quote` 실패는 FR-024대로 마지막 값을 유지한다).
#
# 백필(`make_client`)은 하루 한 번 도는 일회성이고 **빠짐 없이 받는 것**이 목적이다.
# 2026-09-09 국내장 시간에 10초 타임아웃으로 48종목이 전부 빠졌다 — 같은 코드가 전날
# 장 마감 후에는 한 번도 안 걸렸다. 장중에는 넉넉히 기다리고 재시도해야 한다.
REQUEST_TIMEOUT = float(os.environ.get("KIS_REQUEST_TIMEOUT", "10"))
BACKFILL_REQUEST_TIMEOUT = float(os.environ.get("KIS_BACKFILL_TIMEOUT", "30"))
# 토큰 발급은 1분당 1회 제한(EGW00133) — 즉시 재시도는 무조건 또 403이라 분 단위로 기다린다.
TOKEN_RETRY_WAIT = float(os.environ.get("KIS_TOKEN_RETRY_WAIT", "65"))
TOKEN_RETRIES = 3

# 접근토큰 캐시. **KIS는 토큰 발급을 1분에 1회로 제한한다.** 토큰 자체는 24시간 유효한데
# 프로세스마다 새로 발급받으면, CLI를 두 번 연달아 돌리는 것만으로 403이 난다.
# 파일에 담아 프로세스 사이에서 재사용한다. 레포가 아니라 홈 디렉터리에 둔다 — 베어러
# 자격증명이라 실수로 커밋될 자리에 두지 않는다.


def _default_token_cache() -> Path:
    """홈을 못 찾으면 임시 디렉터리로 물러선다.

    `Path.home()`은 `HOME`이 없으면 `RuntimeError`를 던진다. 이 값이 **모듈 최상단**에서
    계산되므로 그 예외는 임포트를 통째로 실패시키고, `collector-price` 컨테이너가 기동조차
    못 한다 — 캐시는 편의일 뿐인데 상시 서비스를 죽이는 자리에 두지 않는다.
    """
    try:
        return Path.home() / ".penguinmilk-kis-token.json"
    except (RuntimeError, OSError):
        return Path(tempfile.gettempdir()) / ".penguinmilk-kis-token.json"


TOKEN_CACHE_PATH = Path(os.environ.get("KIS_TOKEN_CACHE") or _default_token_cache())
TOKEN_ISSUE_COOLDOWN_HINT = (
    "KIS 접근토큰 발급은 1분에 1회다. 방금 발급받았다면 1분 뒤 다시 시도한다 "
    f"(캐시: {TOKEN_CACHE_PATH})"
)

# 해외 기간별시세(일봉). 1콜 100행 상한은 2026-09-03 실측 — BYMD로 과거 페이징한다.
OVERSEAS_DAILY_PATH = "/uapi/overseas-price/v1/quotations/dailyprice"
OVERSEAS_DAILY_TR_ID = "HHDFS76240000"

# 국내 기간별시세(일봉) — `daily_price` 실데이터 원천.
#
# ⚠️ **아래 네 상수와 응답 필드명은 KIS 문서 기준이고 실호출로 검증하지 않았다.**
# 해외 쪽(위)은 2026-09-03 실측이 끝났지만 국내는 이번에 처음 붙인다. 전체 백필 전에
# `python -m collector.batch_daily --probe 005930` 으로 응답을 눈으로 확인한다 —
# 필드명이 다르면 조용히 0건이 되고, 그러면 그 종목만 옛 목 데이터가 남는다.
DOMESTIC_DAILY_PATH = "/uapi/domestic-stock/v1/quotations/inquire-daily-itemchartprice"
DOMESTIC_DAILY_TR_ID = "FHKST03010100"
# 0 = 수정주가. 액면분할·유상증자를 반영한 값이라 과거 구간이 현재가와 같은 축에 놓인다.
# 원주가(1)를 쓰면 분할 시점에 차트가 계단처럼 튄다. 해외도 MODP=1(수정주가)로 맞춰 둔다.
DOMESTIC_ADJUSTED_PRICE = "0"
DOMESTIC_DAILY_FIELDS = ("stck_bsop_date", "stck_clpr", "acml_vol")  # 날짜·종가·누적거래량

# 국내휴장일조회 — 미래 구간 휴장일 원천의 KR 쪽 (009 FR-001, plan R1-b).
#
# **`opnd_yn`으로 판정한다.** 응답에는 영업일(`bzdy_yn`)·거래일(`tr_day_yn`)·결제일
# (`sttl_day_yn`)도 오는데, 주문을 받을 수 있는 날인지를 말하는 것은 개장일(`opnd_yn`)이다.
# KIS 공식 샘플도 주문 가능 여부는 이 필드로 보라고 적는다.
#
# 한 번에 24일씩 온다. 연속 조회 키(`CTX_AREA_NK`·`CTX_AREA_FK`) 대신 **기준일을 마지막
# 날 다음으로 미는 방식**을 쓴다 — 2026-09-14 실측에서 그 방식으로 2028-12-31까지 이어졌고,
# 페이징 상태를 들고 다니지 않아 중간 실패에서 다시 시작하기 쉽다.
#
# ⚠️ KIS 공식 샘플 주석: *"국내휴장일조회 서비스는 당사 원장서비스와 연관되어 있어 단시간
# 내 다수 호출시 서비스에 영향을 줄 수 있어 가급적 1일 1회 호출 부탁드립니다."* 그래서
# 호출부는 하루 한 번만 부른다.
DOMESTIC_HOLIDAY_PATH = "/uapi/domestic-stock/v1/quotations/chk-holiday"
DOMESTIC_HOLIDAY_TR_ID = "CTCA0903R"
# 페이지 수 상한. 한 번에 24일씩 오므로 365일이면 16페이지면 끝나지만, 응답이 같은
# 날짜만 되돌려 주는 경우에 무한 루프가 되지 않게 못을 박는다.
DOMESTIC_HOLIDAY_MAX_PAGES = 40


class KisClient:
    """토큰 수명 관리 + 한도 백오프. 2026-09-03 실키 검증."""

    def __init__(
        self,
        app_key: str,
        app_secret: str,
        *,
        timeout: float = REQUEST_TIMEOUT,
        retry_on_timeout: bool = False,
    ):
        """@param retry_on_timeout 읽기 타임아웃을 백오프 재시도 대상에 넣을지.

        <b>기본이 `False`인 것은 상시 수집기를 위해서다.</b> 60초 주기로 48종목을 도는
        루프에서 한 종목을 최대 `MAX_RETRIES`번 붙잡으면 나머지 종목의 시세까지 늦는다 —
        그 자리에서는 포기하고 다음 주기에 다시 받는 편이 낫다.
        일회성 백필만 `True`로 켠다({@link make_client}).
        """
        self.app_key = app_key
        self.app_secret = app_secret
        self.timeout = timeout
        self.retry_on_timeout = retry_on_timeout
        self._token: str | None = None
        self._token_expires_at = 0.0
        self._last_call_at = 0.0
        self._load_cached_token()

    def _space_out(self) -> None:
        """직전 호출로부터 `MIN_CALL_INTERVAL`이 지날 때까지 기다린다.

        <p><b>클라이언트 안에 두는 이유</b>: 호출부가 여럿이고(상시 폴링 루프, 일봉 백필,
        `--probe`) 종목 루프가 보지 못하는 호출도 있다 — 미국 거래소 탐색은 `fetch_quote`
        한 번에 최대 3콜을 던진다. 종목 루프에 `sleep`을 넣으면 그 3콜은 그대로 몰린다.
        모든 호출이 지나가는 곳은 여기 하나뿐이다.
        """
        wait = MIN_CALL_INTERVAL - (time.monotonic() - self._last_call_at)
        if wait > 0:
            time.sleep(wait)
        self._last_call_at = time.monotonic()

    def _cache_id(self) -> str:
        """앱키를 식별하되 값은 남기지 않는다 — 키가 바뀌면 캐시를 버려야 한다."""
        return hashlib.sha256(self.app_key.encode()).hexdigest()[:16]

    def _load_cached_token(self) -> None:
        """살아 있는 캐시 토큰이 있으면 쓴다. 없거나 깨졌으면 조용히 무시한다."""
        try:
            cached = json.loads(TOKEN_CACHE_PATH.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        if cached.get("cache_id") != self._cache_id():
            return  # 다른 앱키로 받은 토큰이다
        if time.time() >= float(cached.get("expires_at", 0)):
            return
        self._token = cached.get("access_token")
        self._token_expires_at = float(cached["expires_at"])
        log.info("KIS 토큰 캐시 재사용 (%ds 남음)", int(self._token_expires_at - time.time()))

    def _save_cached_token(self) -> None:
        try:
            TOKEN_CACHE_PATH.write_text(json.dumps({
                "cache_id": self._cache_id(),
                "access_token": self._token,
                "expires_at": self._token_expires_at,
            }), encoding="utf-8")
            os.chmod(TOKEN_CACHE_PATH, 0o600)
        except OSError:
            # 캐시는 편의다. 못 써도 수집은 계속한다 — 다만 다음 실행이 또 발급을 시도한다.
            log.warning("토큰 캐시 저장 실패: %s", TOKEN_CACHE_PATH)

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
        # 발급 한도(1분당 1회)에 걸리면 KIS는 403을 던진다 — 2026-09-03 실측.
        # 앞선 발급이 성공했을 때만 나는 오류라 0.5초 백오프로는 절대 안 풀린다.
        # 토큰 캐시(`_load_cached_token`)가 대부분 막아 주지만, 캐시가 없는 첫 실행과
        # 만료 직후에는 여기로 온다. 그때는 기다리는 수밖에 없다.
        for attempt in range(TOKEN_RETRIES):
            try:
                with urllib.request.urlopen(request, timeout=10) as response:
                    data = json.loads(response.read())
                break
            except urllib.error.HTTPError as e:
                if attempt < TOKEN_RETRIES - 1:
                    log.warning(
                        "KIS 토큰 발급 HTTP %d — %.0fs 대기 후 재시도 %d/%d",
                        e.code, TOKEN_RETRY_WAIT, attempt + 1, TOKEN_RETRIES - 1,
                    )
                    time.sleep(TOKEN_RETRY_WAIT)
                    continue
                # 끝까지 실패하면 사유를 그대로 올린다. KIS는 이유를 본문의 `msg_cd`·`msg1`에
                # 담는데, 상태 코드만 봐서는 "키가 틀렸다"와 "너무 자주 발급했다"가 갈리지 않는다.
                detail = ""
                try:
                    detail = e.read().decode("utf-8", "replace").strip()
                except Exception:  # noqa: BLE001 - 본문을 못 읽는다고 원인을 덮지 않는다
                    pass
                if e.code in (403, 429):
                    raise RuntimeError(f"{TOKEN_ISSUE_COOLDOWN_HINT}\nKIS 응답: {detail}") from e
                raise RuntimeError(f"KIS 토큰 발급 실패 ({e.code})\nKIS 응답: {detail}") from e
        self._token = data["access_token"]
        # 24h 유효 — 만료 5분 전 재발급
        self._token_expires_at = time.time() + int(data.get("expires_in", 86400)) - 300
        log.info("KIS 토큰 발급, %ds 유효", int(data.get("expires_in", 86400)))
        self._save_cached_token()

    def token(self) -> str:
        if self._token is None or time.time() >= self._token_expires_at:
            self._issue_token()
        return self._token

    def get(self, path: str, tr_id: str, params: dict) -> dict:
        """GET + 한도 지수 백오프. 401류는 토큰 재발급 1회.

        <p><b>읽기 타임아웃은 `retry_on_timeout`일 때만 재시도한다.</b> 예전에는 `HTTPError`만
        잡아서 `TimeoutError`·`URLError`가 백오프 루프를 통째로 건너뛰고 밖으로 나갔다.
        그러면 `real_daily_prices`의 종목별 `except`가 그 종목을 실패로 적고 넘어가,
        **한 번 느린 응답에 종목 하나가 통째로 빠졌다** — 2026-09-09 국내장 시간에 48종목이
        전부 그렇게 빠졌다. 다만 상시 수집기에서는 그 즉시 포기가 오히려 옳다(생성자 주석).
        """
        url = f"{BASE_URL}{path}?{urllib.parse.urlencode(params)}"
        retry_after: str | None = None
        for attempt in range(MAX_RETRIES):
            headers = {
                "authorization": f"Bearer {self.token()}",
                "appkey": self.app_key,
                "appsecret": self.app_secret,
                "tr_id": tr_id,
                "Content-Type": "application/json",
            }
            self._space_out()
            retry_after = None
            try:
                with urllib.request.urlopen(
                    urllib.request.Request(url, headers=headers), timeout=self.timeout
                ) as response:
                    data = json.loads(response.read())
            except urllib.error.HTTPError as e:
                retry_after = e.headers.get("Retry-After") if e.headers else None
                if e.code == 401:
                    self._token = None  # 다음 루프에서 재발급
                    data = None
                # 403은 토큰 만료가 아니라 한도/권한이다. 여기서 토큰을 버리면 곧바로
                # 발급 한도(1분당 1회)에 다시 걸린다 — 버리지 말고 백오프만 태운다.
                elif e.code in (403, 429) or e.code >= 500:
                    data = None
                else:
                    raise
            except (urllib.error.URLError, TimeoutError, OSError) as e:
                # 연결·읽기 실패. 백필은 백오프를 태우고, 상시 수집기는 그대로 올려보내
                # 호출부가 그 종목만 건너뛰게 한다(생성자 주석).
                if not self.retry_on_timeout:
                    raise
                log.warning("KIS 응답 없음 %s (%s)", path, type(e).__name__)
                data = None
            if data is not None and data.get("msg_cd") != RATE_LIMIT_CODE:
                return data
            if attempt == MAX_RETRIES - 1:
                break
            delay = _retry_delay(attempt, retry_after)
            log.warning("KIS 재시도 %d/%d (%.1fs 대기)", attempt + 1, MAX_RETRIES - 1, delay)
            time.sleep(delay)
        raise RuntimeError(f"KIS 호출 실패 ({MAX_RETRIES}회): {path}")


# 미국 현재가에서 찾아낸 거래소를 종목별로 기억한다. 장중 60초 폴링마다 후보를
# 처음부터 훑으면 NYSE 종목은 매 주기 2콜, 그 밖은 3콜씩 한도를 태운다.
_US_EXCHANGE_CACHE: dict[str, str] = {}


def fetch_quote(client: KisClient, market: str, code: str) -> dict | None:
    """현재가 1건 → 메시지 페이로드. 값은 문자열 그대로(정밀도 보존).

    2026-09-03 실키 검증: 국내 `output.stck_prpr`/`stck_sdpr`, 미국 `output.last`/`base`
    모두 정상. 미국은 장 마감 후에도 `last`에 **마지막 체결가(당일 종가)** 가 남는다 —
    빈 값이 아니다. 따라서 시세 없음(None)은 장 시간이 아니라 종목/거래소 불일치를 뜻한다.
    """
    if market == "KR":
        data = client.get(
            "/uapi/domestic-stock/v1/quotations/inquire-price",
            tr_id="FHKST01010100",
            params={"FID_COND_MRKT_DIV_CODE": "J", "FID_INPUT_ISCD": code},
        )
        output = data.get("output") or {}
        price = output.get("stck_prpr")
        if not price:
            return None
        # 전일종가는 `stck_sdpr`(기준가)로 바로 온다 — 현재가에서 `prdy_vrss`를 빼는 건
        # 그 필드의 부호 규약(별도 `prdy_vrss_sign`)에 기대는 계산이라 하락일에 뒤집힌다.
        # 권리락·액면분할일에도 기준가가 변동률의 실제 분모라 이쪽이 맞다.
        prev_close = output.get("stck_sdpr") or str(
            Decimal(price) - Decimal(output.get("prdy_vrss") or "0")
        )
        as_of = int(time.time())
    else:
        output = {}
        # 거래소 코드는 종목별로 다르다 — 순서대로 시도. 틀린 거래소는 오류가 아니라
        # rt_cd=0 + 전 필드 빈 문자열로 온다(실측). 그래서 `last`가 채워졌는지로만 가른다.
        cached = _US_EXCHANGE_CACHE.get(code)
        for exchange in [cached] if cached else _overseas_exchanges("NAS,NYS,AMS"):
            data = client.get(
                "/uapi/overseas-price/v1/quotations/price",
                tr_id="HHDFS00000300",
                params={"AUTH": "", "EXCD": exchange, "SYMB": code},
            )
            output = data.get("output") or {}
            if output.get("last"):
                _US_EXCHANGE_CACHE[code] = exchange
                break
        else:
            _US_EXCHANGE_CACHE.pop(code, None)  # 캐시가 빗나갔으면 다음 주기에 다시 탐색
        price, prev_close = output.get("last"), output.get("base")
        if not price:
            return None
        as_of = int(time.time()) - US_DELAY_SECONDS  # 15분 지연 시세 (FR-024 기준 시각)
    return {"market": market, "code": code, "price": price, "prevClose": prev_close, "asOf": as_of}


def _overseas_exchanges(default: str = "AMS,NAS,NYS") -> list[str]:
    """거래소 코드 후보. USO·GLD는 NYSE Arca 상장이고 KIS에서는 `AMS`다(2026-09-03 실측).

    일봉(ETF)과 현재가(개별주)는 잘 맞는 순서가 달라 기본값을 호출부에서 준다.
    """
    return os.environ.get("KIS_US_EXCHANGES", default).split(",")


def fetch_overseas_daily_rows(
    client: KisClient, symbol: str, start: date, end: date
) -> list[tuple[date, float, int]]:
    """해외 종목 일봉 → [(날짜, 종가, 거래량)] 오름차순, `start`~`end` 양끝 포함.

    1콜당 100행이라 `BYMD`(조회 기준일)를 과거로 밀며 페이징한다. 응답이 비거나 더
    과거로 가지 못하면(상장 이전) 멈춘다 — 무한 루프 방지.

    거래량(`tvol`)은 `daily_price.volume`이 요구한다. 매크로(USO·GLD)는 종가만 쓰므로
    {@link fetch_overseas_daily}가 이 함수를 감싸 종가만 돌려준다 — 페이징 로직이 두 벌이
    되면 한쪽만 고쳐지는 일이 생긴다.
    """
    exchange = None
    points: dict[date, tuple[float, int]] = {}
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
                points[observed] = (float(raw_close), _as_volume(row.get("tvol")))

        if oldest <= start:   # 요청 구간 시작을 지났다 — 더 받을 이유가 없다
            break
        if oldest >= cursor:  # 더 과거로 못 간다 — 상장 이전이거나 응답이 한 지점뿐
            break
        cursor = oldest - timedelta(days=1)

    return [(day, close, volume) for day, (close, volume) in sorted(points.items())]


def fetch_overseas_daily(
    client: KisClient, symbol: str, start: date, end: date
) -> list[tuple[date, float]]:
    """해외 일봉의 (날짜, 종가)만 — 매크로 원천(T065)이 쓴다.

    ECOS 국제상품가격은 월별이 최소 단위라 유가·금값의 간접 매핑이 월 1회만 발동했다.
    USO·GLD는 현물이 아니라 ETF지만, 우리가 쓰는 값은 절대가가 아니라 **일간 변동률과
    σ₂₀ 대비 크기**라 추종 오차가 판정에 들어오지 않는다.
    """
    return [(day, close) for day, close, _ in fetch_overseas_daily_rows(client, symbol, start, end)]


def _as_volume(raw: object) -> int:
    """거래량 문자열 → int. 없거나 깨졌으면 0 ({@link is_traded} 참고)."""
    try:
        return int(float(str(raw)))
    except (TypeError, ValueError):
        return 0


def is_traded(volume: int) -> bool:
    """그날 실제로 거래가 있었는가 — KIS 응답의 성질을 아는 판정이다.

    **개장 전에 조회하면 KIS가 오늘 행을 전일 종가·거래량 0으로 채워 보낸다**
    (2026-09-08 03:00 ET, NVDA 실측: `2026-09-08 | 230.36 | 0`, 직전 거래일 09-04와 같은 종가).

    <p><b>이 함수를 `fetch_*`가 직접 부르지 않는다.</b> 조회 함수는 응답을 그대로 옮기고,
    무엇을 거래일로 볼지는 쓰는 쪽이 정한다. 조회 안에서 걸러 버리면 종가만 필요한
    매크로 경로(USO·GLD, {@link fetch_overseas_daily})까지 값을 잃는다 — 실제로 그렇게
    넣었다가 `tvol`을 안 주는 기존 테스트 4건이 빈 결과를 받고 깨졌다.
    `daily_price` 적재(`batch_daily.real_daily_prices`)가 유일한 호출부다.
    """
    return volume > 0


def fetch_domestic_daily(
    client: KisClient, code: str, start: date, end: date
) -> list[tuple[date, float, int]]:
    """국내 종목 일봉 → [(날짜, 종가, 거래량)] 오름차순, `start`~`end` 양끝 포함.

    해외와 달리 조회 구간을 직접 받지만 1콜 100행 상한은 같아서, 종료일을 과거로 밀며
    페이징한다(해외 `BYMD`와 같은 모양).

    ⚠️ 경로·TR ID·필드명 미검증 — 모듈 상단 상수 주석 참고. 전체 백필 전에
    `--probe`로 한 종목을 찍어 본다.
    """
    date_field, close_field, volume_field = DOMESTIC_DAILY_FIELDS
    points: dict[date, tuple[float, int]] = {}
    cursor = end

    while cursor >= start:
        data = client.get(DOMESTIC_DAILY_PATH, DOMESTIC_DAILY_TR_ID, {
            "FID_COND_MRKT_DIV_CODE": "J",
            "FID_INPUT_ISCD": code,
            "FID_INPUT_DATE_1": start.strftime("%Y%m%d"),
            "FID_INPUT_DATE_2": cursor.strftime("%Y%m%d"),
            "FID_PERIOD_DIV_CODE": "D",
            "FID_ORG_ADJ_PRC": DOMESTIC_ADJUSTED_PRICE,
        })
        rows = data.get("output2") or []
        if not rows:
            break

        oldest = cursor
        for row in rows:
            raw_date, raw_close = row.get(date_field), row.get(close_field)
            if not raw_date or not raw_close:
                continue
            try:
                observed = datetime.strptime(raw_date, "%Y%m%d").date()
            except ValueError:
                continue
            oldest = min(oldest, observed)
            if start <= observed <= end:
                points[observed] = (float(raw_close), _as_volume(row.get(volume_field)))

        if oldest <= start:
            break
        if oldest >= cursor:
            break
        cursor = oldest - timedelta(days=1)

    return [(day, close, volume) for day, (close, volume) in sorted(points.items())]


def fetch_kr_holidays(client: KisClient, start: date, end: date) -> dict[date, bool]:
    """국내 개장 여부 → `{날짜: 개장이면 True}`, `start`~`end` 양끝 포함.

    **판정하지 않고 관측만 돌려준다.** 어떤 날을 휴장으로 볼지는 호출부가 정한다
    (`batch_daily.sync_future_holidays`) — 원천이 둘이고 서로 어긋날 때의 규칙이
    이 함수가 아니라 그쪽에 있다.

    응답에 없는 날짜는 결과에도 없다. 빈 칸을 개장으로 채우면 원천이 일부만 답했을 때
    그 구간이 통째로 거래일이 되는데, 그 방향의 오류가 되돌리기 어렵다.
    """
    opened: dict[date, bool] = {}
    cursor = start

    for _ in range(DOMESTIC_HOLIDAY_MAX_PAGES):
        if cursor > end:
            break
        data = client.get(DOMESTIC_HOLIDAY_PATH, DOMESTIC_HOLIDAY_TR_ID, {
            "BASS_DT": cursor.strftime("%Y%m%d"),
            "CTX_AREA_NK": "",
            "CTX_AREA_FK": "",
        })
        rows = data.get("output") or []
        if not rows:
            break

        newest = cursor - timedelta(days=1)
        for row in rows:
            raw_date, raw_open = row.get("bass_dt"), row.get("opnd_yn")
            if not raw_date or not raw_open:
                continue
            try:
                observed = datetime.strptime(raw_date, "%Y%m%d").date()
            except ValueError:
                continue
            newest = max(newest, observed)
            if start <= observed <= end:
                opened[observed] = raw_open.strip().upper() == "Y"

        if newest < cursor:  # 이 페이지가 앞으로 못 갔다 - 더 불러도 같은 자리다
            break
        cursor = newest + timedelta(days=1)

    return opened


def fetch_daily(
    client: KisClient, market: str, code: str, start: date, end: date
) -> list[tuple[date, float, int]]:
    """시장에 맞는 일봉 조회. 호출부가 국내·해외를 갈라 알 필요가 없다."""
    if market == "KR":
        return fetch_domestic_daily(client, code, start, end)
    return fetch_overseas_daily_rows(client, code, start, end)


def make_client() -> KisClient:
    """백필용 KIS 클라이언트 — **넉넉히 기다리고 재시도한다**(상수 주석 참고).

    키가 없으면 여기서 멈춘다 — 호출부마다 검사하지 않는다.
    """
    app_key, app_secret = os.environ.get("KIS_APP_KEY"), os.environ.get("KIS_APP_SECRET")
    if not app_key or not app_secret:
        raise SystemExit("KIS_APP_KEY/KIS_APP_SECRET 없음 — .env에 채우고 다시 실행한다")
    return KisClient(
        app_key, app_secret, timeout=BACKFILL_REQUEST_TIMEOUT, retry_on_timeout=True
    )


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


# ── 실시간 체결 프레임 (011 T020) ──────────────────────────────────────────
#
# 국내주식 실시간체결가(`H0STCNT0`)가 오는 모양. **2026-09-17 09:06 KST 실서버에서 받아 확인했다.**
#
#   0|H0STCNT0|002|005930^090623^255750^2^2250^0.89^…^20260917^20^N^…
#   ↑암호화   ↑TR_ID   ↑건수  ↑ `^`로 구분된 필드가 건수만큼 이어붙는다
#
# **한 프레임에 여러 건이 들어온다.** 개장 직후에는 두세 건이 함께 오는 것을 실제로 봤다.
# 건당 필드 수를 상수로 박지 않고 `전체 ÷ 건수`로 구하는 이유가 이것이다 — 원천이 필드를 더해도
# 파서가 조용히 어긋나지 않는다.
REALTIME_CODE = 0          # 종목코드          005930
REALTIME_TIME = 1          # 체결시간 HHMMSS   090623
REALTIME_PRICE = 2         # 현재가            255750
REALTIME_SIGN = 3          # 전일대비부호      2
REALTIME_DIFF = 4          # 전일대비(절댓값)  2250
REALTIME_DATE = 33         # 영업일자 YYYYMMDD 20260917

#: 전일대비부호 — 1 상한 · 2 상승 · 3 보합 · 4 하한 · 5 하락.
#: 전일대비가 절댓값이라 부호로 방향을 되살려야 전일종가가 나온다.
_SIGN_UP = {"1", "2"}
_SIGN_DOWN = {"4", "5"}

KST = timezone(timedelta(hours=9))


def parse_realtime_trades(payload: str) -> list[dict]:
    """실시간 체결 프레임 → `ingest.price.kr` 메시지 목록 (011 FR-003).

    **주기 조회와 같은 모양으로 낸다.** 받는 쪽이 출처를 구분할 필요가 없어야 하므로 필드 이름도
    타입도 `fetch_quote`가 내는 것과 같다.

    **가격은 원천 표기를 그대로 쓴다.** 전일종가만 현재가와 전일대비로 되살리는데, 그 계산도
    `Decimal`로 해서 자릿수를 잃지 않는다.

    읽지 못하는 건은 조용히 건너뛴다 — 한 건 때문에 같은 프레임의 나머지를 버리면 안 된다.
    """
    head, _, body = payload.partition("|")
    if head == "1":
        # 암호화 프레임이다. 체결가 채널은 평문으로 오지만(구독 응답의 `encrypt:N`), 원천이
        # 바꾸면 읽을 수 없는 바이트를 숫자로 해석하게 된다. 조용히 틀리느니 버리고 남긴다.
        log.warning("암호화된 실시간 프레임은 읽지 않는다")
        return []
    if head != "0":
        return []
    tr_id, _, rest = body.partition("|")
    count_text, _, fields_text = rest.partition("|")
    try:
        count = int(count_text)
    except ValueError:
        return []
    if count <= 0 or not fields_text:
        return []

    fields = fields_text.split("^")
    width = len(fields) // count
    if width <= REALTIME_DATE:
        # 필드가 기대보다 짧다. 배치가 바뀐 것이므로 추측해서 읽지 않는다.
        log.warning("실시간 프레임의 필드 수가 예상과 다르다: tr_id=%s width=%s", tr_id, width)
        return []

    messages = []
    for index in range(count):
        chunk = fields[index * width:(index + 1) * width]
        message = _realtime_message(chunk)
        if message is not None:
            messages.append(message)
    return messages


def _realtime_message(chunk: list[str]) -> dict | None:
    try:
        price = Decimal(chunk[REALTIME_PRICE])
        diff = Decimal(chunk[REALTIME_DIFF] or "0")
        sign = chunk[REALTIME_SIGN]
        if sign in _SIGN_UP:
            prev_close = price - diff
        elif sign in _SIGN_DOWN:
            prev_close = price + diff
        else:
            prev_close = price
        traded_at = datetime.strptime(
            chunk[REALTIME_DATE] + chunk[REALTIME_TIME], "%Y%m%d%H%M%S"
        ).replace(tzinfo=KST)
    except (ValueError, ArithmeticError, IndexError):
        return None
    return {
        "market": "KR",
        "code": chunk[REALTIME_CODE],
        "price": chunk[REALTIME_PRICE],
        "prevClose": str(prev_close),
        "asOf": int(traded_at.timestamp()),
    }


# ── 실시간 구독 대상 고르기 (011 T022 · FR-004) ────────────────────────────

#: 한 세션에 등록할 수 있는 종목 수. 42번째가 `OPSP0008 / MAX SUBSCRIBE OVER`로 거부된다
#: (2026-09-15 실측). **앱키 하나가 세션 하나만 열어** 세션을 나눠 늘릴 수도 없다.
REALTIME_SUBSCRIBE_LIMIT = int(os.environ.get("KIS_REALTIME_LIMIT", "41"))


def select_realtime_codes(
    companies: list[tuple[str, str]],
    volumes: dict[str, int] | None = None,
    limit: int = REALTIME_SUBSCRIBE_LIMIT,
) -> tuple[list[str], list[tuple[str, str]]]:
    """`(실시간에 등록할 국내 종목코드, 주기 조회로 남길 (시장, 코드))` (FR-004).

    **해외는 실시간에 올리지 않는다.** 채널 자체는 열려 있는 것을 확인했지만(research R1)
    프레임 배치를 실측하지 못했다 — 미국장이 열려 있을 때 한 번 받아 확인한 뒤에 올린다.
    추측한 필드 위치로 가격을 읽으면 **조용히 틀린 숫자**가 화면에 뜬다.

    **넘치면 거래량 상위부터 자른다.** 어느 기준이든 자의적이지만, 값이 자주 바뀌는 종목일수록
    실시간의 이득이 크다는 점에서 거래량이 가장 그럴듯하다. 거래량을 모르는 종목은 뒤로 간다.

    지금 종목 구성(국내 24)에서는 상한에 닿지 않아 이 분기가 실제로는 갈리지 않는다. 그래도
    만들어 두는 이유는 종목이 늘면 **조용히 일부만 실시간이 되기** 때문이다 — 그때 로그와
    지표에 드러나야 한다.
    """
    volumes = volumes or {}
    domestic = [code for market, code in companies if market == "KR"]
    overseas = [(market, code) for market, code in companies if market != "KR"]

    domestic.sort(key=lambda code: (-volumes.get(code, 0), code))
    realtime = domestic[:limit]
    overflow = [("KR", code) for code in domestic[limit:]]
    return realtime, overflow + overseas


#: 종목별 최근 거래량을 읽는 질의.
#:
#: **모듈 상수로 빼 둔 것은 테스트가 읽기 위해서다.** 컬럼 이름이 스키마와 어긋나도 파이썬은
#: 아무 말을 하지 않고, 실행해야 `UndefinedColumn`으로 터진다. 2026-09-17 배포에서 `traded_on`이
#: 그렇게 터져 수집기가 통째로 죽었다 — 실제 컬럼은 `trade_date`다.
#: `test_price_kis_volume_query.py`가 이 문자열을 `specs/001-foundation/schema.sql`과 대조한다.
RECENT_VOLUMES_SQL = """
SELECT c.code, dp.volume
  FROM company c
  JOIN LATERAL (
       SELECT volume FROM daily_price
        WHERE company_id = c.id
     ORDER BY trade_date DESC
        LIMIT 1
  ) dp ON TRUE
 WHERE c.market = 'KR'
"""


def load_recent_volumes(dsn: str) -> dict[str, int]:
    """종목별 최근 거래량. 없으면 빈 사전이라 호출부가 코드 순으로 자른다."""
    with pg.connect(dsn) as conn, conn.cursor() as cur:
        cur.execute(RECENT_VOLUMES_SQL)
        return {code: int(volume) for code, volume in cur.fetchall()}


# ── 실시간 수신 루프 (011 T020·T021) ───────────────────────────────────────


def _realtime_backoff(attempt: int) -> float:
    """재연결까지 기다릴 초. 지수로 늘리고 지터를 섞는다 (FR-002).

    지터가 필요한 이유는 재시작이 겹치기 때문이다. 배포로 수집기와 백엔드가 같이 내려갔다 오면
    둘이 같은 시각에 원천을 두드리고, 고정 간격이면 다음 시각에도 같이 두드린다.
    """
    delay = min(1.0 * 2**attempt, 30.0)
    return delay / 2 + random.random() * (delay / 2)


def run_realtime(app_key: str, app_secret: str, codes: list[str], producer, stop=None) -> None:
    """실시간 체결을 받아 `ingest.price.kr`에 그대로 넣는다.

    **끊기면 스스로 다시 붙고 이전에 등록했던 종목을 다시 구독한다**(FR-002). 새 연결에는 구독이
    하나도 없으므로, 다시 붙는 것만으로는 값이 오지 않는다 — 재연결과 재구독은 한 세트다.

    @param stop 루프를 멈출지 묻는 함수. 테스트와 종료 처리가 쓴다
    """
    attempt = 0
    while stop is None or not stop():
        sock = None
        try:
            approval_key = kis_ws.issue_approval_key(app_key, app_secret)
            sock = kis_ws.connect()
            for code in codes:
                kis_ws.subscribe(sock, approval_key, kis_ws.TR_ID_DOMESTIC_TRADE, code)
            log.info("실시간 구독 %d종목", len(codes))
            attempt = 0
            _pump(sock, producer, stop)
        except Exception:
            log.exception("실시간 연결이 끊겼다 — 다시 붙는다")
        finally:
            if sock is not None:
                try:
                    sock.close()
                except OSError:
                    pass
        if stop is not None and stop():
            break
        time.sleep(_realtime_backoff(attempt))
        attempt += 1


def _pump(sock, producer, stop=None) -> None:
    """한 연결이 살아 있는 동안 프레임을 읽어 넘긴다."""
    while stop is None or not stop():
        opcode, payload = kis_ws.recv_frame(sock)
        if opcode == kis_ws.OPCODE_PING:
            # 답하지 않으면 서버가 끊는다.
            kis_ws.send_pong(sock)
            continue
        if opcode == kis_ws.OPCODE_CLOSE:
            raise ConnectionError("서버가 연결을 닫았다")
        if opcode != kis_ws.OPCODE_TEXT:
            continue
        if payload.startswith("{"):
            # 구독 응답·오류 통지. 실패를 삼키지 않도록 남긴다.
            log.info("실시간 제어 메시지: %s", payload[:200])
            continue
        for message in parse_realtime_trades(payload):
            kafka.produce_json(
                producer, kafka.INGEST_PRICE_KR, [json.dumps(message).encode()],
                key=message["code"],
            )


def main() -> None:
    parser = argparse.ArgumentParser(description="KIS 시세 → ingest.price.{us,kr}")
    parser.add_argument("--interval", type=int, default=60, help="폴링 주기(초)")
    parser.add_argument("--codes", default=None, help="쉼표 구분 (기본: company 테이블 전체)")
    parser.add_argument("--once", action="store_true", help="1회 수집 후 종료")
    parser.add_argument(
        "--realtime", action="store_true",
        help="국내 종목을 실시간 웹소켓으로 받는다. 상한을 넘는 종목과 해외는 주기 조회로 남는다"
    )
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

    if args.realtime:
        from common import config

        volumes = load_recent_volumes(config.PG_DSN) if config.PG_DSN else {}
        realtime_codes, companies = select_realtime_codes(companies, volumes)
        # **어느 종목이 어느 경로인지 드러낸다**(FR-004). 조용히 일부만 실시간이 되면
        # "그 종목만 안 움직인다"를 원인 없이 보게 된다.
        log.info(
            "실시간 %d종목, 주기 조회 %d종목 (상한 %d)",
            len(realtime_codes), len(companies), REALTIME_SUBSCRIBE_LIMIT,
        )
        if companies:
            log.info("주기 조회로 남는 종목: %s", ", ".join(f"{m}:{c}" for m, c in companies))
        # 주기 조회 루프가 메인 스레드라 수신 루프를 옆에 둔다. 데몬으로 두어 메인이 끝나면
        # 함께 내려간다 — 상시 서비스라 정상 종료는 컨테이너 중지가 맡는다.
        threading.Thread(
            target=run_realtime,
            args=(app_key, app_secret, realtime_codes, producer),
            name="kis-realtime",
            daemon=True,
        ).start()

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
