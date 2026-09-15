"""확정 창 셋 — 뉴스 백필이 채우는 구간 (009 FR-005-A · tasks T014, S15P21E103-238).

<p><b>왜 코드에 두는가.</b> 이 날짜들이 지금까지 문서와 실행 명령에만 있었다. 그래서 창을
돌릴 때마다 `--from`·`--to`를 손으로 적었고, 검증도 같은 날짜를 다시 손으로 적어야 했다.
한쪽이 하루라도 어긋나면 **검증이 채우지 않은 구간을 통과시키거나, 채운 구간을 실패로
부른다.** 창을 읽는 곳이 셋(실행·검증·기록)이므로 정의는 하나여야 한다.

<pre>
  W1 코로나 침체       2020-02-03 ~ 2020-04-26
  W2 러우전쟁 충격     2022-02-07 ~ 2022-05-01
  W3 최근 12주         실행일 직전 84일 (기준일 포함)
</pre>

<p><b>셋 다 84일(12주)이고 합이 252일이다.</b> 예산 6만 크레딧이 275일을 사 주므로 여유가
23일이다(T014). 창 하나를 13주로 늘리면 `guards.estimate_backfill`이 상한을 넘는다.

<p><b>하한은 2019년 10월이다.</b> GDELT가 기사 제목을 그때 추가했고 그 이전은 제목이
0퍼센트라 `batch/relevance.py`가 볼 텍스트가 없다(스펙 FR-009-A). W1이 그 뒤라 성립한다.

<p><b>순서.</b> 사건 구간을 먼저 채운다(W1 → W2 → W3). 시나리오가 성립하는 데 필요한 것이
사건 쪽이고, W3는 일일 배치가 이미 상당 부분 채워 두어 마지막에 돌려도 가장 싸다.
"""

from dataclasses import dataclass
from datetime import date, timedelta

# 12주. 창 하나의 길이이고 셋이 같다.
WINDOW_DAYS = 84

# GDELT가 `PAGE_TITLE`을 채우기 시작한 시점. 이보다 앞선 창은 제목이 0퍼센트라
# 관련성 게이트가 볼 텍스트가 없다(2026-09-15 아카이브 실측).
USABLE_FLOOR = date(2019, 10, 1)


@dataclass(frozen=True)
class Window:
    """확정 창 하나. `start`와 `end`는 양끝을 포함한다."""

    key: str
    name: str
    start: date
    end: date

    @property
    def days(self) -> int:
        return (self.end - self.start).days + 1

    def dates(self) -> list[date]:
        return [self.start + timedelta(days=i) for i in range(self.days)]

    def contains(self, day: date) -> bool:
        return self.start <= day <= self.end

    def __str__(self) -> str:
        return f"{self.key} {self.name} {self.start}~{self.end}({self.days}일)"


W1 = Window("W1", "코로나 침체", date(2020, 2, 3), date(2020, 4, 26))
W2 = Window("W2", "러우전쟁 충격", date(2022, 2, 7), date(2022, 5, 1))


def w3(reference: date) -> Window:
    """최근 12주 — 기준일을 **포함해** 84일을 거슬러 올라간다."""
    return Window("W3", "최근 12주", reference - timedelta(days=WINDOW_DAYS - 1), reference)


def windows(reference: date) -> list[Window]:
    """채우는 순서 그대로 — 사건 구간 먼저, 최근이 마지막이다."""
    return [W1, W2, w3(reference)]


def total_days(reference: date) -> int:
    return sum(w.days for w in windows(reference))
