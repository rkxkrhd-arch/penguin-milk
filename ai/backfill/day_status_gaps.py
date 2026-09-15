"""완료 기록이 아직 없는 국가 × 날짜를 찾는다 — 009 T015 마무리 한 바퀴.

<p><b>왜 필요한가.</b> 체인은 `report.run`이 0으로 끝나면 그 날짜를 끝난 것으로 적고 다음
날짜로 간다. 그런데 **근거 ID 검증에 걸린 군집은 제목이 그 실행에서 안 붙는다.** 그러면
`news_day_status`에는 행이 남지 않는데(T011의 판정이 "제목이 다 붙었는가"이므로 그것이 맞다),
체인의 기록에는 끝난 날로 남아 재개가 그 날짜를 건너뛴다. 남은 제목을 다시 시도할 사람이
없어지는 것이다.

<p>2026-09-16 W1 첫날이 그랬다 — 업종 라벨 276건 중 8건이 제목 없이 남아 다섯 국가 중 둘만
기록됐다.

<p><b>이 모듈은 찾기만 한다.</b> 다시 부르는 일은 {@link backfill.sweep}이 한다. 나누는
이유는 chain과 같다 — PG를 읽으려면 컨테이너 안이어야 하고, `docker exec`로 단계를 부르려면
호스트여야 한다.

<pre>
  $ python -m backfill.day_status_gaps --from 2020-02-03 --to 2020-04-26
  {"dates": ["2020-02-03"], "pairs": [["cn", "2020-02-03"]], "missing_titles": 8}
</pre>

<p><b>판정 기준은 `day_status_seed`와 같은 SQL에서 온다.</b> 무엇이 "끝난 날"인지가 세 군데
(`report.run` · 초기 적재 · 마무리)에서 갈리면 어느 쪽이 맞는지 알 수 없게 된다.
"""

import argparse
import json
import sys
from datetime import date

from backfill.day_status_seed import SELECT_EXISTING, SELECT_LABELED
from common import config, pg


def find_gaps(cur, start_on: date, end_on: date) -> dict:
    """완료 기록이 없는 국가 × 날짜. 업종 라벨이 있는 것만 본다.

    라벨이 하나도 없는 국가 × 날짜는 애초에 제목 대상이 아니라(FR-015) 여기 나오지 않는다.
    그런 날은 다시 불러도 크레딧을 쓰지 않으므로 넣을 이유도 없다.
    """
    cur.execute(SELECT_LABELED, {"start_on": start_on, "end_on": end_on})
    labeled = cur.fetchall()
    cur.execute(SELECT_EXISTING, {"start_on": start_on, "end_on": end_on})
    recorded = {(row[0], row[1]) for row in cur.fetchall()}

    pairs, missing_titles = [], 0
    for country, occurred_on, missing, total in labeled:
        if not total:
            continue
        if (country, occurred_on) in recorded and not missing:
            continue
        pairs.append((country, occurred_on))
        missing_titles += missing
    return {
        "pairs": sorted((c, d.isoformat()) for c, d in pairs),
        "dates": sorted({d.isoformat() for _c, d in pairs}),
        "missing_titles": missing_titles,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="완료 기록이 없는 국가 × 날짜 (009 T015)")
    ap.add_argument("--from", dest="from_date", required=True, help="YYYY-MM-DD")
    ap.add_argument("--to", dest="to_date", required=True, help="YYYY-MM-DD")
    args = ap.parse_args(argv)

    start_on = date.fromisoformat(args.from_date)
    end_on = date.fromisoformat(args.to_date)
    if end_on < start_on:
        raise SystemExit(f"--to({end_on})가 --from({start_on})보다 앞이다")
    if not config.PG_DSN:
        print("PG_DSN 없음", file=sys.stderr)
        return 2

    with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
        gaps = find_gaps(cur, start_on, end_on)
    print(json.dumps(gaps, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
