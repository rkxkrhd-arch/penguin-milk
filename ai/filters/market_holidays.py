"""미래 구간 휴장일 원천 — 개발 시점에 뽑아 커밋한 파일 (009 FR-001, plan §Phase 0 R1-b).

새벽 체인 ①의 `batch_daily --only calendar`는 오늘부터 365일을 **평일 = 거래일**로 넣고,
적재가 `DO NOTHING`이라 한 번 거래일로 들어간 미래 휴장일은 다음 실행이 고치지 못한다.
그 날들을 알려 주는 원천이 필요하고, 그중 개발 시점에 고정할 수 있는 몫이 이 파일이다.

| 시장 | 적용 원천 | 이 파일의 몫 |
| --- | --- | --- |
| US | 이 파일 하나 | `holidays` XNYS 생성 + **NYSE 공식 표 대조** |
| KR | KIS 국내휴장일조회(`price_kis.fetch_kr_holidays`) | `holidays` XKRX 생성 — 교차 확인용 |

**KR 두 원천은 합집합으로 쓴다**(plan R1-b: "둘 중 하나라도 휴장이라 하면 휴장"). KIS는
확정된 달력을 주고 라이브러리는 법 규칙으로 앞날을 계산하므로, 대체공휴일 규정이나
선거일처럼 가까워져야 지정되는 날은 KIS에 늦게 들어온다. 2026-09-14 실측에서 그렇게
갈린 날이 4건이다(2027-05-03 노동절 대체 · 2027-07-19 제헌절 대체 · 2028-04-12 총선 ·
2028-10-05 추석 대체). **거래일로 잘못 넣는 쪽이 되돌리기 어렵다** — 그날 주문을 받아
버리면 체결이 남는다. 그래서 어느 한쪽이 휴장이라고 하면 휴장으로 넣는다.

**런타임에 `holidays`를 부르지 않는다.** 헌법 V(의존성을 늘리지 않는다)에 걸리기 때문에,
개발 시점에 이 모듈의 생성기로 CSV를 뽑아 커밋하고 배치는 그 CSV만 읽는다. 그래서
`import holidays`는 {@link generate}(생성기) 안에만 있고 모듈 최상단에는 없다 — 최상단에
두면 `ai/requirements.txt`에 없는 패키지 때문에 새벽 체인이 ImportError로 죽는다.

**생성할 때 NYSE 공식 표와 대조한다.** `holidays`는 법 규칙으로 앞날을 계산하므로 거래소가
직접 낸 값과 어긋날 수 있다. 어긋나면 파일을 쓰지 않고 실패로 끝낸다 — 틀린 휴장일이
조용히 커밋되는 것보다 생성이 실패하는 편이 낫다.

사용(개발 전용): python -m filters.market_holidays --generate
"""

import csv
from datetime import date
from pathlib import Path

HOLIDAYS_PATH = Path(__file__).resolve().parent / "market_holidays.csv"

# 파일이 담는 해. 당해 + 다음 2년으로 NYSE 공개 범위와 같게 맞춘다. 동기화 범위가
# 오늘~+365일이므로 두 해면 덮이고, 세 번째 해는 연말에 생성이 늦어도 구멍이 나지 않게
# 두는 여유다. 해가 바뀌면 생성기를 다시 돌리고 사람이 한 번 본다.
GENERATED_YEARS = (2026, 2027, 2028)

# 시장별 `holidays` 거래소 달력 코드. 생성기만 쓴다.
HOLIDAY_CALENDARS = {"US": "XNYS", "KR": "XKRX"}

# 해마다 나오는 평일 휴장일 수의 상식 범위. 라이브러리가 통째로 빈 결과를 주거나
# 반대로 쏟아 내는 릴리스를 생성 단계에서 잡는다. 과거 실측은 KR 13~19 · US 9~11이고
# (plan §Phase 0 R1) 위쪽은 `batch_daily.MAX_WEEKDAY_CLOSURES_PER_YEAR`와 같은 값이다.
WEEKDAY_CLOSURES_PER_YEAR = {"KR": (13, 25), "US": (9, 15)}

# NYSE 공식 휴장일 표 (nyse.com/markets/hours-calendars, 2026-09-15 확인).
# `holidays` XNYS 생성 결과를 이 표와 대조하고 어긋나면 생성이 실패한다.
#
# 2028년에 신정이 없는 것은 오타가 아니다 — 2028-01-01이 토요일이라 공식 표에도 `—`다.
# 주말은 어차피 거래일이 아니므로 대체 휴장도 없다.
#
# **조기 폐장은 이 표에 없다.** NYSE는 2026-11-27 · 2026-12-24 · 2027-11-26 · 2028-07-03 ·
# 2028-11-24에 13:00 ET로 닫는데, 휴장일이 아니라 거래일의 시각 변경이라 003 주문 마감의
# 동작 결정이 필요하다. 별도 이슈로 뺐다(S15P21E103-242).
NYSE_OFFICIAL = {
    date(2026, 1, 1): "New Year's Day",
    date(2026, 1, 19): "Martin Luther King Jr. Day",
    date(2026, 2, 16): "Washington's Birthday",
    date(2026, 4, 3): "Good Friday",
    date(2026, 5, 25): "Memorial Day",
    date(2026, 6, 19): "Juneteenth National Independence Day",
    date(2026, 7, 3): "Independence Day (observed)",
    date(2026, 9, 7): "Labor Day",
    date(2026, 11, 26): "Thanksgiving Day",
    date(2026, 12, 25): "Christmas Day",
    date(2027, 1, 1): "New Year's Day",
    date(2027, 1, 18): "Martin Luther King Jr. Day",
    date(2027, 2, 15): "Washington's Birthday",
    date(2027, 3, 26): "Good Friday",
    date(2027, 5, 31): "Memorial Day",
    date(2027, 6, 18): "Juneteenth National Independence Day (observed)",
    date(2027, 7, 5): "Independence Day (observed)",
    date(2027, 9, 6): "Labor Day",
    date(2027, 11, 25): "Thanksgiving Day",
    date(2027, 12, 24): "Christmas Day (observed)",
    date(2028, 1, 17): "Martin Luther King Jr. Day",
    date(2028, 2, 21): "Washington's Birthday",
    date(2028, 4, 14): "Good Friday",
    date(2028, 5, 29): "Memorial Day",
    date(2028, 6, 19): "Juneteenth National Independence Day",
    date(2028, 7, 4): "Independence Day",
    date(2028, 9, 4): "Labor Day",
    date(2028, 11, 23): "Thanksgiving Day",
    date(2028, 12, 25): "Christmas Day",
}


def parse_holidays(text: str) -> dict[str, dict[date, str]]:
    """CSV 본문 → `{시장: {날짜: 이름}}`. `#` 주석과 빈 줄은 버린다.

    깨진 줄은 조용히 버린다. 이 파일이 하는 일은 "이 날은 쉰다"를 더하는 것뿐이라,
    한 줄을 못 읽으면 그 날이 거래일로 남을 뿐 다른 날을 망가뜨리지 않는다. 반대로
    여기서 예외를 세우면 새벽 체인의 달력 적재가 통째로 멈춘다.
    """
    lines = [ln for ln in text.splitlines() if ln.strip() and not ln.lstrip().startswith("#")]
    out: dict[str, dict[date, str]] = {}
    for row in csv.DictReader(lines):
        market = (row.get("market") or "").strip()
        raw_date = (row.get("cal_date") or "").strip()
        if not market or not raw_date:
            continue
        try:
            cal_date = date.fromisoformat(raw_date)
        except ValueError:
            continue
        out.setdefault(market, {})[cal_date] = (row.get("name") or "").strip()
    return out


def load_holidays(path: Path | None = None) -> dict[str, dict[date, str]]:
    """커밋된 파일을 읽는다. 파일이 없으면 빈 결과 — 호출부가 "원천 조회 실패"로 다룬다."""
    target = path or HOLIDAYS_PATH
    try:
        return parse_holidays(target.read_text(encoding="utf-8"))
    except OSError:
        return {}


def generate(years=GENERATED_YEARS) -> list[tuple[str, date, str]]:
    """`holidays`로 시장별 휴장일을 뽑아 대조한다. **개발 전용이다.**

    US는 NYSE 공식 표와 날짜 집합을 맞춰 보고 어긋나면 `SystemExit`으로 끝낸다. 이름까지
    맞추지는 않는다 — 라이브러리와 거래소의 표기가 달라질 수 있고(`Washington's Birthday`
    vs `Presidents' Day`), 달력을 고치는 것은 날짜이지 이름이 아니다.

    **KR에는 대조할 공식 표가 없다.** KRX는 NYSE처럼 3년치 표를 고정 주소로 내지 않는다.
    대신 KR 쪽은 이 파일이 단독 원천이 아니라 KIS와의 합집합에서 한쪽일 뿐이라, 이 파일이
    한 해를 통째로 놓쳐도 KIS가 받친다. 그래서 개수 범위 검사까지만 한다.

    주말은 버린다. `holidays`가 주말에 얹힌 원래 날짜를 줄 수 있는데, 주말은 이미
    비거래일이라 동기화가 할 일이 없고 NYSE 공식 표에도 그런 줄은 없다.
    """
    import holidays  # noqa: PLC0415 - 개발 전용. 런타임 의존으로 올리지 않는다(헌법 V)

    wanted = set(years)
    rows: list[tuple[str, date, str]] = []
    for market, calendar in sorted(HOLIDAY_CALENDARS.items()):
        found = {
            day: name
            for day, name in holidays.financial_holidays(calendar, years=list(years)).items()
            if day.weekday() < 5
        }
        if market == "US":
            official = {d: n for d, n in NYSE_OFFICIAL.items() if d.year in wanted}
            missing = sorted(set(official) - set(found))
            extra = sorted(set(found) - set(official))
            if missing or extra:
                raise SystemExit(
                    "holidays XNYS가 NYSE 공식 표와 어긋난다 - 파일을 쓰지 않는다. "
                    f"공식에만 있는 날 {[str(d) for d in missing]} · "
                    f"라이브러리에만 있는 날 {[str(d) for d in extra]}. "
                    "nyse.com/markets/hours-calendars를 다시 보고 NYSE_OFFICIAL을 고쳐라"
                )
            found = official  # 공식 표의 이름을 쓴다

        low, high = WEEKDAY_CLOSURES_PER_YEAR[market]
        for year in sorted(wanted):
            count = sum(1 for d in found if d.year == year)
            # 2028년 US처럼 신정이 토요일이면 한 건이 통째로 빠진다. 아래쪽은 그래서
            # 한 건의 여유를 둔다. 위쪽은 여유를 두지 않는다 - 넘치는 쪽이 위험하다.
            if not (low - 1 <= count <= high):
                raise SystemExit(
                    f"{market} {year} 평일 휴장일이 {count}건이다 - 상식 범위 "
                    f"{low}~{high} 밖이라 파일을 쓰지 않는다. holidays 릴리스를 확인하라"
                )
        rows += [(market, day, found[day]) for day in sorted(found)]
    return rows


def render(rows: list[tuple[str, date, str]], years=GENERATED_YEARS) -> str:
    """생성 결과 → 커밋할 CSV 본문."""
    header = [
        "# 미래 구간 휴장일 원천 (009 FR-001, plan R1-b). 손으로 고치지 않는다 —",
        "# `python -m filters.market_holidays --generate`가 다시 만든다.",
        "# US: `holidays` XNYS 생성 + NYSE 공식 표(nyse.com/markets/hours-calendars) 대조.",
        "#     이 파일이 US의 단독 원천이다.",
        "# KR: `holidays` XKRX 생성. KIS 국내휴장일조회와 **합집합**으로 쓴다 —",
        "#     한쪽이라도 휴장이라고 하면 휴장이다(plan R1-b).",
        f"# 범위: {years[0]}~{years[-1]}. 해가 바뀌면 다시 생성하고 사람이 한 번 본다.",
        "market,cal_date,name",
    ]
    return "\n".join(header + [f"{m},{d.isoformat()},{n}" for m, d, n in rows]) + "\n"


def main() -> int:
    # 출력은 ASCII 기호만 쓴다 - Windows 콘솔이 cp949라 em dash 하나에 죽는다
    # (price_kis의 --probe가 같은 자리에서 겪었다).
    import sys

    if "--generate" not in sys.argv:
        loaded = load_holidays()
        for market, days in sorted(loaded.items()):
            print(f"{market} {len(days)}일  {min(days)} ~ {max(days)}")
        print(f"생성하려면 --generate ({HOLIDAYS_PATH.name})")
        return 0

    rows = generate()
    HOLIDAYS_PATH.write_text(render(rows), encoding="utf-8")
    counts = {m: sum(1 for r in rows if r[0] == m) for m, _, _ in rows}
    print(f"{HOLIDAYS_PATH} - {counts} (US는 NYSE 공식 표와 일치)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
