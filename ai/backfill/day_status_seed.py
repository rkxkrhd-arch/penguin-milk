"""이미 채워 둔 구간에 완료 기록을 한 번 채운다 — 009 FR-008 · tasks T011 "초기 적재".

<p><b>왜 필요한가.</b> `news_day_status`는 `report.run` 끝에서 남긴다. 그 코드가 들어간 것이
2026-09-15이라, **그 전에 새벽 체인이 채운 날짜에는 행이 없다.** 행이 없는 날은 설계상
"아직 안 채운 날"로 읽히므로(`read_news_day_status`), 이미 토픽이 있는 날짜가 화면에서
미백필로 보인다. 확정 창 W3는 대부분 그 구간이다.

<p><b>무엇을 보고 판정하는가.</b> `report.run`의 완료 판정과 **같은 기준**이다 — 업종 라벨이
있는 `topic` 행 중 `title IS NULL`이 0건이고, 라벨 행이 하나 이상 있으면 끝난 날이다.
판정을 여기서 새로 만들지 않는다. 두 군데가 다른 기준을 쓰면 어느 쪽이 맞는지 알 수 없다.

<pre>
  # 무엇을 적을지만 보여 준다 (아무것도 쓰지 않는다)
  python -m backfill.day_status_seed --from 2026-06-01 --to 2026-09-15

  # 실제로 적는다
  python -m backfill.day_status_seed --from 2026-06-01 --to 2026-09-15 --apply
</pre>

<p><b>기본이 예행이다.</b> `--apply`를 줘야 쓴다. 이 표는 화면이 "열람 가능"을 판정하는
근거라, 잘못 적으면 채우지 않은 날이 열린 것처럼 보인다.

<p><b>이미 있는 행은 건드리지 않는다.</b> `report.run`이 남긴 기록에는 그 실행이 끝난 시각과
그때의 토픽 수가 들어 있다. 이 도구가 덮으면 그 사실이 오늘 시각으로 바뀐다. 없는 날짜만
채우는 것이 이 도구의 전부다.

<p><b>`source`는 `daily`로 적는다.</b> 새벽 체인이 채운 구간을 뒤늦게 기록하는 것이라
그것이 사실에 가깝다. 백필 체인이 채운 날짜는 그 체인이 이미 `backfill`로 적었다.
"""

import argparse
import sys
from datetime import UTC, date, datetime, timedelta

from common import config, pg

COUNTRIES = ("kr", "us", "cn", "jp", "de")

# `report.run._labeled_progress`와 같은 기준이다. 분모는 업종 라벨이 있는 행뿐이고,
# 라벨 없는 군집은 제목 대상이 아니라 영영 `title IS NULL`로 남는다(FR-015).
SELECT_LABELED = """
SELECT country_code, occurred_on,
       count(*) FILTER (WHERE title IS NULL) AS missing,
       count(*) AS labeled
  FROM topic
 WHERE occurred_on BETWEEN %(start_on)s AND %(end_on)s
   AND industry IS NOT NULL
 GROUP BY 1, 2
"""

SELECT_EXISTING = """
SELECT country_code, occurred_on FROM news_day_status
 WHERE occurred_on BETWEEN %(start_on)s AND %(end_on)s
"""


def plan_rows(labeled: list[tuple], existing: set[tuple]) -> tuple[list[dict], list[tuple]]:
    """(적을 행, 건너뛴 것[(국가, 날짜, 사유)]).

    적는 조건은 둘이다 — 라벨 행이 하나 이상이고, 그중 제목이 빈 것이 0건이다.
    """
    rows, skipped = [], []
    for country, occurred_on, missing, total in labeled:
        if (country, occurred_on) in existing:
            skipped.append((country, occurred_on, "이미 기록이 있다"))
            continue
        if not total:
            skipped.append((country, occurred_on, "라벨 행이 없다"))
            continue
        if missing:
            skipped.append((country, occurred_on, f"제목이 {missing}/{total}건 비었다"))
            continue
        rows.append({
            "country_code": country,
            "occurred_on": occurred_on,
            "topic_count": total,
            "completed_at": datetime.now(UTC),
            "source": "daily",
        })
    return rows, skipped


def seed(cur, start_on: date, end_on: date) -> tuple[list[dict], list[tuple]]:
    cur.execute(SELECT_LABELED, {"start_on": start_on, "end_on": end_on})
    labeled = cur.fetchall()
    cur.execute(SELECT_EXISTING, {"start_on": start_on, "end_on": end_on})
    existing = {(row[0], row[1]) for row in cur.fetchall()}
    return plan_rows(labeled, existing)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="이미 채운 구간의 완료 기록을 채운다 (009 T011)")
    ap.add_argument("--from", dest="from_date", required=True, help="YYYY-MM-DD")
    ap.add_argument("--to", dest="to_date", required=True, help="YYYY-MM-DD")
    ap.add_argument("--apply", action="store_true", help="실제로 쓴다. 없으면 예행이다")
    args = ap.parse_args(argv)

    start_on = date.fromisoformat(args.from_date)
    end_on = date.fromisoformat(args.to_date)
    if end_on < start_on:
        raise SystemExit(f"--to({end_on})가 --from({start_on})보다 앞이다")
    if not config.PG_DSN:
        print("PG_DSN 없음", file=sys.stderr)
        return 2

    with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
        rows, skipped = seed(cur, start_on, end_on)
        print(f"{start_on} ~ {end_on} — 적을 행 {len(rows)} · 건너뛴 것 {len(skipped)}")
        by_country: dict[str, int] = {}
        for row in rows:
            by_country[row["country_code"]] = by_country.get(row["country_code"], 0) + 1
        for country in COUNTRIES:
            if by_country.get(country):
                print(f"  {country} {by_country[country]}일")
        reasons: dict[str, int] = {}
        for _, _, why in skipped:
            reasons[why.split("건")[0] if "제목이" in why else why] = \
                reasons.get(why.split("건")[0] if "제목이" in why else why, 0) + 1
        for why, n in sorted(reasons.items(), key=lambda x: -x[1])[:5]:
            print(f"  건너뜀 — {why}: {n}")

        if not args.apply:
            print("예행이다. 실제로 쓰려면 --apply를 준다")
            return 0
        for row in rows:
            pg.upsert_news_day_status(cur, row)
        conn.commit()
        print(f"기록 {len(rows)}행을 넣었다")
    return 0


def days_between(start_on: date, end_on: date) -> list[date]:
    return [start_on + timedelta(days=i) for i in range((end_on - start_on).days + 1)]


if __name__ == "__main__":
    raise SystemExit(main())
