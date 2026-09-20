/**
 * 뉴스 화면의 날짜 어휘 (009 US2 · FR-009·FR-010·FR-017 · `plan-serving.md §S7`).
 *
 * <p><b>날짜는 `YYYY-MM-DD` 문자열로만 다닌다.</b> `Date` 객체를 화면 상태로 들지 않는 이유는
 * `lib/format.ts`의 `formatYmd`가 `Date`를 지나지 않는 이유와 같다 — `new Date("2020-03-13")`은
 * UTC 자정이라 서울에서 읽으면 같은 날이지만 미국 서부에서는 <b>전날 저녁</b>이 되어 하루가
 * 밀린다. 서버가 주는 날짜도 KST 달력 날짜(`news_day_status.day`)이므로 문자열이 곧 값이다.
 *
 * <p>`lib/industry.ts`의 `industryOrNull`과 같은 자리다 — 어휘를 아는 곳이 진입값 검사도 맡는다.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * `?date=` 진입값을 날짜로 바꾼다(FR-017). 아니면 `null`이고 <b>화면은 오늘로 연다.</b>
 *
 * <p>그대로 서버에 넘기면 400 `VALIDATION`이 되어(계약 `AsOfDate`) 지구본·헤드라인·겹침 <b>네
 * 조회가 통째로</b> 실패한다 — 낡은 링크 하나가 첫 화면을 죽이는 것은 나쁜 거래다. 날짜는
 * 좁히는 조건이고 없으면 오늘이면 된다(`industryOrNull`과 같은 판단).
 *
 * <p><b>형식만 보지 않고 실제 달력에 있는 날인지까지 본다.</b> `2026-02-30`은 정규식을 통과하지만
 * 서버의 `LocalDate.parse`가 400을 내고, `Date.UTC(2026, 1, 30)`은 조용히 3월 2일로 넘어간다 —
 * 둘 다 사용자가 적은 날이 아니다. 만들어서 되읽었을 때 같은 숫자가 나오는 것만 통과시킨다.
 *
 * <p>`2026-1-5`·`2026-09-16T00:00`처럼 <b>느슨한 표기도 받지 않는다.</b> 받아서 고쳐 주기 시작하면
 * 캐시 키가 같은 날을 두 가지 문자열로 갖게 된다(`newsQuery`가 문자열을 그대로 키에 넣는다).
 */
export function dateOrNull(raw: string | null): string | null {
  if (raw === null) return null;
  const match = ISO_DATE.exec(raw);
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  const real =
    probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
  return real ? raw : null;
}

/*
 * 렌더 안에서 `new` 하지 않는다(AGENTS.md §5 — 만드는 비용이 수 ms다). `en-CA`는 `YYYY-MM-DD`를
 * 그대로 내놓는 로케일이라 조각을 다시 잇지 않아도 된다.
 */
const KST_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * 오늘 — <b>서울 달력 기준</b>이다. 서버의 "오늘"(`NewsDateResolver`)이 KST라서, 브라우저의 로컬
 * 날짜를 쓰면 미국 저녁 사용자에게는 `▶`가 하루 이르게 막히고 `오늘로`가 서버의 오늘과 다른
 * 날을 가리킨다. 헤더 시각을 `Asia/Seoul`로 고정한 `formatHhmm`과 같은 이유다.
 */
export function todayIsoKst(now: Date = new Date()): string {
  return KST_DAY.format(now);
}

/**
 * 달력 컴포넌트에 넘길 `Date`로 바꾼다 — <b>로컬 자정</b>이다.
 *
 * <p>⚠️ <b>`new Date("2020-03-13")`을 쓰지 않는다.</b> 그 표기는 UTC 자정으로 해석되므로 서울에서
 * 읽으면 같은 날이지만 미국 서부에서는 <b>전날 저녁</b>이 되어 달력이 하루 어긋난 칸을 칠한다
 * (이 파일 맨 위 주석과 같은 함정이다). 조각을 숫자로 넘기면 그 브라우저의 로컬 달력에 그대로
 * 놓인다.
 *
 * <p><b>{@link dateToIso}와 짝이다.</b> 만든 것을 같은 방식으로 되읽는 한 시간대가 끼어들 자리가
 * 없다 — 달력은 로컬 달력 위에서만 돌고, 서버에 나가는 값은 다시 문자열이다.
 */
export function isoToDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** 달력이 돌려준 `Date`를 다시 `YYYY-MM-DD`로. {@link isoToDate}와 같은 로컬 기준이다. */
export function dateToIso(date: Date): string {
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${mm}-${dd}`;
}

/**
 * 며칠 뒤(음수면 앞)의 날짜. 달·해 경계와 윤년은 `Date.UTC`가 넘겨 준다.
 *
 * <p>UTC로 계산하는 이유: 로컬 `Date`로 하루를 더하면 서머타임이 바뀌는 날 23시간이 더해져
 * 같은 날이 두 번 나온다. 달력 날짜만 다루는 함수라 시간대가 끼어들 자리가 없어야 한다.
 */
export function shiftDate(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + days));
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  return `${shifted.getUTCFullYear()}-${mm}-${dd}`;
}
