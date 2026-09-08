"""환율 수집기 (T038, FR-001) — 수출입은행 영업일 11시 고시 1회 → ingest.fx.

사용: python -m collector.fx_koreaexim            # 데몬: 매 영업일 11:00 KST 수집
       python -m collector.fx_koreaexim --once     # 즉시 1회 (재시도 포함)
       python -m collector.fx_koreaexim --mock --rate 1390.50   # 목 주입 (quickstart US2)

⚠ 헌법 III: 여기에는 환산·조회·계산·캐시 코드가 없다 — 고시값을 ingest.fx로 **전달만** 한다.
fx_rate 적재는 스트림 잡, fx:* 캐시는 001 FxGate/FxCacheWarmer 소관.
"""

import argparse
import http.cookiejar
import json
import logging
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from common import kafka

log = logging.getLogger("fx_koreaexim")

KST = ZoneInfo("Asia/Seoul")
API_URL = "https://oapi.koreaexim.go.kr/site/program/financial/exchangeJSON"
ANNOUNCE_HOUR = 11  # 영업일 11:00 KST 고시
RETRY_DELAYS = [60, 300, 600, 1800, 3600]  # 고시 미게시 재시도 — 최대 5회 후 다음 영업일

# 일시적 연결 오류 재시도 (위의 RETRY_DELAYS와 다른 층위 — 저건 "아직 고시가 없다",
# 이건 "연결이 끊겼다"). 2026-09-03 소급 수집 중 WinError 10054(연결 강제 종료)를
# 한 번 만났다. 재현은 안 됐지만 백필은 영업일마다 1콜이라 550일이면 약 390콜이고,
# 재시도가 없으면 그중 한 번의 리셋으로 런 전체가 죽는다. gdelt_archive와 같은 패턴.
CONNECT_RETRY_COUNT = 3
CONNECT_RETRY_BACKOFF_SECONDS = 5.0


def parse_usd_rate(rows: list[dict]) -> str | None:
    """AP01 응답에서 USD 매매기준율(deal_bas_r)만 꺼낸다. "1,390.5" → "1390.5" (표기 정리
    — 환산·계산이 아니다). 비영업일은 빈 배열 → None."""
    for row in rows:
        if row.get("cur_unit") == "USD":
            rate = (row.get("deal_bas_r") or "").replace(",", "")
            return rate or None
    return None


def build_message(rate: str, announced_at: datetime) -> dict:
    return {"rate": rate, "asOf": int(announced_at.timestamp()), "source": "koreaexim"}


# oapi.koreaexim.go.kr는 302 리다이렉트 + 세션 쿠키를 요구한다 — 쿠키 없이 따라가면
# 빈 응답이 온다 (2026-09-02 실측, S15P21E103-122). 쿠키 유지 opener로 호출한다.
_opener = urllib.request.build_opener(
    urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
)


def fetch_rate(auth_key: str, search_date: str) -> str | None:
    """그 날짜의 USD 매매기준율. 비영업일·고시 전이면 None.

    연결 오류는 여기서 재시도한다 — 호출자가 데몬(`collect_once`)이든 소급 수집
    (`batch_daily.fetch_fx_series`)이든 같은 보호를 받게 하려는 것이다. 4xx는
    재시도하지 않는다: 인증키·파라미터 문제라 기다려도 낫지 않는다.
    """
    query = urllib.parse.urlencode({"authkey": auth_key, "searchdate": search_date, "data": "AP01"})
    request = urllib.request.Request(
        f"{API_URL}?{query}", headers={"User-Agent": "penguin-milk-collector"}
    )

    last_err: Exception = RuntimeError("unreachable")
    for attempt in range(1, CONNECT_RETRY_COUNT + 1):
        try:
            with _opener.open(request, timeout=10) as response:
                body = response.read()
            break
        except urllib.error.HTTPError as e:
            if 400 <= e.code < 500:
                raise  # 인증·요청 오류 — 재시도해도 같다
            last_err = e
        except OSError as e:  # URLError·ConnectionResetError·timeout 포함
            last_err = e
        if attempt == CONNECT_RETRY_COUNT:
            raise last_err
        log.warning(
            "수출입은행 호출 실패(%d/%d) %s — %s",
            attempt, CONNECT_RETRY_COUNT, search_date, last_err,
        )
        time.sleep(CONNECT_RETRY_BACKOFF_SECONDS * attempt)

    if not body:  # 쿠키 미인식 등으로 빈 응답 — 고시 재시도 루프가 처리
        return None
    return parse_usd_rate(json.loads(body))


def publish(producer, message: dict) -> None:
    kafka.produce_json(producer, kafka.INGEST_FX, [json.dumps(message).encode()])
    log.info("sent ingest.fx <- %s", message)


def collect_once(producer, auth_key: str, now: datetime) -> bool:
    """오늘 고시를 재시도 포함 수집. 성공 여부 반환."""
    announced_at = now.replace(hour=ANNOUNCE_HOUR, minute=0, second=0, microsecond=0)
    for i, delay in enumerate([0, *RETRY_DELAYS]):
        if delay:
            log.warning("고시 없음 — %ds 후 재시도 (%d/%d)", delay, i, len(RETRY_DELAYS))
            time.sleep(delay)
        try:
            rate = fetch_rate(auth_key, now.strftime("%Y%m%d"))
        except Exception:
            log.exception("수출입은행 호출 실패")
            rate = None
        if rate:
            publish(producer, build_message(rate, announced_at))
            return True
    log.error("오늘 고시 수집 실패 — 다음 영업일에 재시도 (FxGate는 last 값으로 서빙)")
    return False


def next_announce(now: datetime) -> datetime:
    """다음 영업일(주말 제외 — 공휴일은 고시 없음 → 재시도 소진 후 넘어간다) 11:00 KST."""
    candidate = now.replace(hour=ANNOUNCE_HOUR, minute=0, second=0, microsecond=0)
    if candidate <= now:
        candidate += timedelta(days=1)
    while candidate.weekday() >= 5:  # 토·일
        candidate += timedelta(days=1)
    return candidate


def main() -> None:
    parser = argparse.ArgumentParser(description="수출입은행 환율 고시 → ingest.fx")
    parser.add_argument("--once", action="store_true", help="즉시 1회 수집 후 종료")
    parser.add_argument("--mock", action="store_true", help="API 없이 목 고시 주입")
    parser.add_argument("--rate", default="1390.50", help="--mock일 때 고시값")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO)
    producer = kafka.make_producer()

    if args.mock:
        publish(producer, build_message(args.rate, datetime.now(KST)))
        return

    auth_key = os.environ.get("KOREAEXIM_API_KEY")
    if not auth_key:
        raise SystemExit(
            "KOREAEXIM_API_KEY 없음 — 목 주입: python -m collector.fx_koreaexim --mock"
        )

    if args.once:
        collect_once(producer, auth_key, datetime.now(KST))
        return

    while True:  # 데몬: 매 영업일 11:00 KST
        wake_at = next_announce(datetime.now(KST))
        log.info("다음 수집 %s", wake_at.isoformat())
        time.sleep(max(0.0, (wake_at - datetime.now(KST)).total_seconds()))
        collect_once(producer, auth_key, datetime.now(KST))


if __name__ == "__main__":
    main()
