"""목 데이터 생성기 (T018) — quickstart·파티션 픽스처용.

결정적(같은 seed → 같은 바이트)이며, US1~US5 검증 시나리오를 내장한다:
- 매체 오염: pollnews.example의 마지막 날 기사 72%에 같은 개체명, 전날은 0회 (FR-006)
- 직접 매핑: 마지막 날 미국 파티션에 엔비디아 사건 42건 중 19건 언급 (US1 시나리오 7)
- 정규화 사전: 영어 기사 제목·개체명에 semiconductor (US1 시나리오 9)
- 매크로: σ 워밍업 20일 + 마지막 날 rate 3σ 변동 (2σ 확신식 검증)

실행:  python generate_mock.py --out out --days 90 --end 2026-08-28
출력:  news/{country}/{date}.jsonl · market_calendar.csv · macro_daily.csv
       prices.csv · financials.jsonl
"""

import argparse
import csv
import itertools
import json
import random
from datetime import date, timedelta
from pathlib import Path

COUNTRIES = ["kr", "us", "cn", "jp", "de"]
LANG = {"kr": "ko", "us": "en", "cn": "zh", "jp": "ja", "de": "de"}
POLLUTED_MEDIA = "pollnews.example"
POLLUTED_ENTITY = "badminton world federation"
_SEQ = itertools.count()  # URL 유일성 — generate() 호출마다 초기화(결정성 유지)

EVENTS = [
    ("수출규제", ["nvidia", "commerce department"]),
    ("실적발표", ["samsung electronics"]),
    ("유가급등", ["opec"]),
    ("금리결정", ["fed"]),
    ("전기차판매", ["byd", "toyota"]),
    ("semiconductor demand", ["tsmc", "semiconductor"]),
]


def _news_row(rng, country, day, source, event, entities):
    n = rng.randrange(10**6)
    # URL은 **파티션 안에서 유일해야 한다** — 랜덤 6자리만 쓰면 파티션당 최대 900건에서
    # 생일 문제로 30% 넘게 충돌하고, 정규화 후 같은 article_key가 되어 파이프라인이
    # 중복으로 거절한다(common.cluster_id). 단조 증가 일련번호로 유일성을 보장한다.
    seq = next(_SEQ)
    return {
        "url": f"https://{source}/{country}/{day}/{event.replace(' ', '-')}-{n}-{seq}",
        "title": f"[{country}] {event} 소식 {n % 97}",
        "summary": f"{event} 관련 상보 — 사건 축 {n % 7}",
        "source": source,
        "published_at": f"{day}T{rng.randrange(24):02d}:{rng.randrange(60):02d}:00+00:00",
        "lang": LANG[country],
        "tone": round(rng.uniform(-5, 5), 2) if source != "rss.example" else None,
        "entities": entities,
        "ingest_source": "rss" if source == "rss.example" else "gdelt",
    }


def _write_news(rng, out, country, day, is_last, is_prev_last):
    rows = []
    for _ in range(rng.randrange(200, 601)):
        event, ents = rng.choice(EVENTS)
        picked = [e for e in ents if rng.random() < 0.6]
        rows.append(_news_row(rng, country, day, f"news{rng.randrange(8)}.example", event, picked))

    if country == "us" and is_last:  # 엔비디아 사건 42건, 19건 언급 (19/42 = 0.45 > 0.3)
        for i in range(42):
            ents = ["nvidia"] if i < 19 else []
            rows.append(_news_row(rng, country, day, "usnews.example", "수출규제", ents))
    if country == "kr" and (is_last or is_prev_last):  # 오염 매체 — 마지막 날만 72%
        for i in range(320):
            ents = [POLLUTED_ENTITY] if (is_last and i < 231) else []  # 231/320 = 0.72
            rows.append(_news_row(rng, country, day, POLLUTED_MEDIA, "실적발표", ents))

    p = out / "news" / country
    p.mkdir(parents=True, exist_ok=True)
    with (p / f"{day}.jsonl").open("w", encoding="utf-8", newline="\n") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n")


def _write_calendar(out, start, end):
    with (out / "market_calendar.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["market", "cal_date", "is_trading_day", "open_at", "close_at"])
        d = start
        while d <= end + timedelta(days=30):
            trading = d.weekday() < 5
            for market, o, c in (("KR", "00:00", "06:30"), ("US", "13:30", "20:00")):
                w.writerow(
                    [market, d, trading,
                     f"{d}T{o}:00+00:00" if trading else "",
                     f"{d}T{c}:00+00:00" if trading else ""]
                )
            d += timedelta(days=1)


def _write_macro(rng, out, start, end):
    base = {"rate": 3.0, "oil": 80.0, "fx": 1350.0, "gold": 2400.0}
    sigma = {"rate": 0.01, "oil": 0.02, "fx": 0.005, "gold": 0.01}
    with (out / "macro_daily.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["variable", "obs_date", "value", "change_pct"])
        d = start - timedelta(days=30)  # σ₂₀ 워밍업 여유
        vals = dict(base)
        while d <= end:
            if d.weekday() < 5:
                for var in base:
                    chg = rng.gauss(0, sigma[var])
                    if var == "rate" and d == end:
                        chg = 3 * sigma[var]  # 마지막 날 3σ — 간접 매핑이 나와야 하는 날
                    vals[var] *= 1 + chg
                    w.writerow([var, d, round(vals[var], 4), round(chg, 6)])
            d += timedelta(days=1)


def _write_prices_financials(rng, out, start, end):
    tickers = [("US", "NVDA"), ("KR", "005930"), ("US", "XOM"), ("KR", "105560")]
    with (out / "prices.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["market", "code", "trade_date", "close_local", "volume"])
        for market, code in tickers:
            px = 100.0
            d = start
            while d <= end:
                if d.weekday() < 5:
                    px *= 1 + rng.gauss(0, 0.02)
                    w.writerow([market, code, d, round(px, 4), rng.randrange(10**5, 10**7)])
                d += timedelta(days=1)
    with (out / "financials.jsonl").open("w", encoding="utf-8", newline="\n") as f:
        for market, code in tickers:
            f.write(json.dumps({
                "market": market, "code": code, "fiscal_period": "2026Q2",
                "disclosed_on": str(end - timedelta(days=10)),
                "facts": {"revenue": rng.randrange(10**9, 10**10), "net_income": None},
            }, sort_keys=True) + "\n")


def generate(out_dir: str | Path, days: int = 90, end: str = "2026-08-28", seed: int = 42):
    global _SEQ
    _SEQ = itertools.count()  # 호출마다 초기화 — 같은 인자면 같은 산출물(결정성 테스트)
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    end_d = date.fromisoformat(end)
    start_d = end_d - timedelta(days=days - 1)
    rng = random.Random(seed)

    d = start_d
    while d <= end_d:
        for country in COUNTRIES:
            _write_news(rng, out, country, str(d), d == end_d, d == end_d - timedelta(days=1))
        d += timedelta(days=1)
    _write_calendar(out, start_d, end_d)
    _write_macro(rng, out, start_d, end_d)
    _write_prices_financials(rng, out, start_d, end_d)
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="out")
    ap.add_argument("--days", type=int, default=90)
    ap.add_argument("--end", default="2026-08-28")
    ap.add_argument("--seed", type=int, default=42)
    a = ap.parse_args()
    p = generate(a.out, a.days, a.end, a.seed)
    print(f"generated: {p}")
