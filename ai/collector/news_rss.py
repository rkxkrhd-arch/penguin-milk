"""국내 RSS 15분 폴링 수집기 (T025, FR-001).

확정 6피드(`ai/filters/rss_feeds.csv`) 화이트리스트만 본다 — 다른 목록은 없다(DP-03).
RSS는 제목·요약·시각·기자명만 준다. **기자명은 파싱만 하고 저장하지 않는다**
(001 `topic_article`에 그 컬럼이 없다, 헌법 VII). 톤·개체명은 우리 분석기가 낸다
(`entities: []`, `tone: None`으로 발행 — GDELT 톤과 섞지 않는다, FR-001).
조건부 GET(ETag/Last-Modified)으로 대역폭을 아끼고 중복 파싱을 피한다.
"""

import argparse
import calendar
import csv
import html
import json
import time
import urllib.request
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

from batch.relevance import classify
from common import metrics
from common.dictionaries import load_dictionaries
from common.kafka import INGEST_NEWS, make_producer, produce_json

POLL_INTERVAL_SECONDS = 15 * 60

LOG = metrics.setup_logging("collector-rss")


def load_feeds(path: Path) -> list[tuple[str, str]]:
    with path.open(encoding="utf-8") as f:
        return [(row["name"], row["url"]) for row in csv.DictReader(f)]


def _cache_path(state_dir: Path, feed_name: str) -> Path:
    return state_dir / f"{feed_name}.json"


def _load_cache(state_dir: Path, feed_name: str) -> dict:
    p = _cache_path(state_dir, feed_name)
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


def _save_cache(state_dir: Path, feed_name: str, cache: dict) -> None:
    state_dir.mkdir(parents=True, exist_ok=True)
    _cache_path(state_dir, feed_name).write_text(json.dumps(cache), encoding="utf-8")


def _unescape(text: str | None) -> str:
    """`feedparser`가 낸 문자열에 남은 HTML 엔티티를 **한 번만** 푼다 (S15P21E103-181).

    제목의 따옴표가 엔티티인 채로 화면까지 나갔다. 2026-09-09 토픽 레포트에서 관측한
    것이다:

        &#039;김지찬 AG 차출→대체 1순위&#039; 박승규 &quot;당연한 선발은 없다…&quot;

    화면만의 문제가 아니었다. 이 문자열이 키워드 후보 추출과 임베딩 입력으로 들어가고,
    006 검색은 제목을 2순위 매칭 대상으로 삼는다.

    **한 겹인 근거는 관측이고 그 범위는 여기까지다** (코드리뷰 2026-09-09). 우리가 본
    것은 "원천 RSS가 한 겹으로 보낸다"가 아니라 "`feedparser`를 통과한 결과에 한 겹이
    남아 있었다"이다. 원문과 이 함수 사이에 그 라이브러리가 있고, CDATA나 콘텐츠 타입에
    따라 그쪽 처리가 갈릴 수 있다. 확인한 것보다 넓게 단정하지 않는다.

    **`news_gdelt.py`처럼 두 번 풀면 안 된다.** 그쪽은 GKG의 PAGE_TITLE이 이중
    인코딩이라 두 번이 맞다. 여기서 두 번 풀면 본문이 엔티티를 **글자 그대로**
    보여주려고 `&amp;quot;`로 적어 보낸 경우에 그 의도를 먹는다. 감싼 횟수만큼만 푼다.

    `None`을 받으면 빈 문자열로 본다. `entry.get("summary", "")`의 기본값은 **키가 없을
    때만** 적용되므로, 키가 있고 값이 `None`이면 그대로 흘러와 `TypeError`로 그 피드의
    수집이 통째로 멈춘다. `feedparser`가 실제로 그 값을 내는 경우는 확인하지 못했지만
    막는 비용이 한 줄이고 실패했을 때 그날 그 매체 기사가 전부 빠진다.
    """
    return html.unescape(text or "")


def parse_entry(entry: dict, source: str) -> dict | None:
    """feedparser 엔트리 → raw/news 레코드. url·title·게시시각 없으면 버린다.

    `published_at`은 GDELT와 같은 ISO 8601 UTC 문자열로 낸다. feedparser의
    `published`(RFC 2822 원문, 예: "Fri, 04 Sep 2026 02:45:00 +0900")을 그대로
    실으면 jobs/etl_news.py가 ISO 형식만 파싱하는 지점에서 죽는다 — 두 수집기가
    같은 컬럼에 다른 포맷을 실으면 하류가 결국 하나는 못 읽는다. `published_parsed`는
    feedparser가 이미 UTC로 정규화해 둔 struct_time이라 이걸 쓴다(`time.mktime`은
    로컬 시간대로 잘못 해석한다 — UTC 그대로 해석하는 `calendar.timegm`이 맞다).
    """
    url = entry.get("link")
    title = entry.get("title")
    published_parsed = entry.get("published_parsed")
    if not url or not title or not published_parsed:
        return None
    published_at = datetime.fromtimestamp(
        calendar.timegm(published_parsed), tz=UTC
    ).isoformat()
    return {
        "url": url,
        "title": _unescape(title),
        "summary": _unescape(entry.get("summary", "")),
        "source": source,
        "source_country": "kr",  # 확정 6피드가 전부 국내 매체다(filters/rss_feeds.csv)
        "region": None,          # RSS는 위치 태그를 주지 않는다 — 국가 판정 2순위 없음
        "published_at": published_at,
        "lang": "ko",
        "tone": None,  # GDELT 톤과 섞지 않는다(FR-001)
        "entities": [],  # 우리 분석기가 낸다(ai-batch 단계, DP-04)
        "ingest_source": "rss",
    }


def poll_feed(
    state_dir: Path,
    name: str,
    url: str,
    dry_run: bool = False,
    dicts=None,
    reasons: Counter | None = None,
) -> int:
    """피드 하나 폴링 — 발행한 레코드 수.

    `dicts`가 있으면 관련성 게이트(T048 결정 A)를 적용한다. GDELT에만 걸고 RSS는
    빼면 KR과 US의 유입 기준이 달라져 국가 간 비교가 깨진다. RSS는 요약문까지
    주므로 게이트가 볼 텍스트가 GDELT(제목 한 줄)보다 넓다.
    """
    import feedparser  # 지연 임포트 — selfcheck·단위 테스트는 feedparser 없이 돈다

    cache = _load_cache(state_dir, name)
    req = urllib.request.Request(url, headers={"User-Agent": "penguinmilk-collector/1"})
    if cache.get("etag"):
        req.add_header("If-None-Match", cache["etag"])
    if cache.get("modified"):
        req.add_header("If-Modified-Since", cache["modified"])

    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            body = resp.read()
            headers = resp.headers
    except urllib.error.HTTPError as e:
        if e.code == 304:  # 변경 없음 — 조건부 GET 적중
            return 0
        raise

    parsed = feedparser.parse(body)
    producer = None if dry_run else make_producer()
    payloads = []
    for entry in parsed.entries:
        record = parse_entry(entry, name)
        if record is None:
            continue
        if dicts is not None:
            verdict = classify(record, dicts)
            if reasons is not None:
                reasons[verdict.reason] += 1
            if not verdict.accepted:
                continue
            record["country"] = verdict.country  # 파티션 키 (T064)
        payloads.append(json.dumps(record, ensure_ascii=False).encode("utf-8"))
    if payloads and producer is not None:
        produce_json(producer, INGEST_NEWS, payloads)

    _save_cache(
        state_dir, name,
        {"etag": headers.get("ETag"), "modified": headers.get("Last-Modified")},
    )
    return len(payloads)


def poll_once(
    feeds_path: Path,
    state_dir: Path,
    dry_run: bool = False,
    dictionaries_dir: str = "dictionaries",
) -> int:
    # 사전은 폴링마다 다시 읽는다 — 별칭 추가가 다음 주기에 반영되게(GDELT와 동일).
    dicts = load_dictionaries(dictionaries_dir)
    reasons: Counter = Counter()
    total = 0
    for name, url in load_feeds(feeds_path):
        try:
            total += poll_feed(state_dir, name, url, dry_run, dicts, reasons)
        except Exception:
            LOG.exception(f"RSS 피드 실패, 다음 주기 재시도: {name}")
    seen = sum(reasons.values())
    metrics.emit(
        "collector-rss",
        {metrics.INGEST_RELEVANCE_RATIO: total / seen if seen else 0.0},
        {"source": "rss", "published": str(total),
         **{k: str(v) for k, v in reasons.items()}},
    )
    LOG.info(f"수집 거름 — 관측 {seen} · 발행 {total} · 분해 {dict(reasons)}")
    return total


def _demo() -> None:
    """자체 점검 — 파서가 title·url·게시시각 없는 엔트리를 버리고 필요한 필드만 남기는지."""
    published_parsed = (2026, 9, 4, 2, 45, 0, 0, 0, 0)  # feedparser struct_time (UTC)
    ok = parse_entry(
        {
            "link": "https://a.example/1", "title": "제목", "author": "기자A",
            "published_parsed": published_parsed,
        },
        "mt",
    )
    assert ok is not None and ok["title"] == "제목" and ok["tone"] is None
    assert ok["lang"] and ok["source_country"]  # ETL이 lang으로 거른다 — NULL 금지
    assert ok["published_at"] == "2026-09-04T02:45:00+00:00"  # GDELT와 같은 ISO 포맷
    assert "author" not in ok and "기자명" not in json.dumps(ok, ensure_ascii=False)
    assert parse_entry({"title": "제목만", "published_parsed": published_parsed}, "mt") is None
    assert parse_entry(
        {"link": "https://a.example/2", "published_parsed": published_parsed}, "mt"
    ) is None  # title 없음 — 버린다
    assert parse_entry({"link": "https://a.example/3", "title": "제목"}, "mt") is None
    # published_parsed 없음(RFC 2822 파싱 실패 등) — 거래일 귀속이 불가능해 버린다


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--feeds", default="filters/rss_feeds.csv")
    ap.add_argument("--state-dir", default="state/rss")
    ap.add_argument("--dictionaries", default="dictionaries", help="관련성 게이트 사전")
    ap.add_argument("--once", action="store_true")
    ap.add_argument("--selfcheck", action="store_true")
    args = ap.parse_args()

    if args.selfcheck:
        _demo()
        print("selfcheck OK")
        return 0

    while True:
        n = poll_once(
            Path(args.feeds), Path(args.state_dir), dictionaries_dir=args.dictionaries
        )
        LOG.info(f"published={n}")
        if args.once:
            return 0
        time.sleep(POLL_INTERVAL_SECONDS)


if __name__ == "__main__":
    raise SystemExit(main())
