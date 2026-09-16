/**
 * 미생성 날짜의 안내 (009 FR-013 · SC-005). 문구는 스펙이 고정했으므로 props가 없다(AGENTS.md §10 —
 * 스펙이 내용을 고정했으면 props 없는 단일 컴포넌트).
 */
export const NOT_PREPARED_MESSAGE = "이 시기는 아직 준비되지 않았습니다";

/**
 * <p><b>`EmptyDayNotice`와 다른 말이다</b>(FR-013). 저쪽은 "그 날은 준비됐는데 볼 것이 없다"이고
 * 이쪽은 "그 날을 아직 채우지 않았다"다. 둘을 한 문구로 합치면 창 셋 밖의 날짜(달력의 대부분)가
 * 전부 "뉴스가 없던 날"로 읽힌다 — 그것은 거짓이다. 그래서 컴포넌트도 나눈다.
 *
 * <p>`role="status"`인 것은 날짜를 바꾸는 조작 뒤에 나타나는 결과라서다 — 포커스는 `◀`에 남아 있고
 * 이 줄은 화면 다른 곳에 서므로, 알리지 않으면 스크린리더 사용자는 날짜가 바뀌었는데 아무 일도 없는
 * 것으로 듣는다.
 *
 * <p>표면은 자기가 갖는다(005 FR-028 · `EmptyDayNotice`와 같은 이유) — 지구본 위에 맨몸 글자를
 * 얹지 않는다.
 */
export function DayNotReadyNotice() {
  return (
    <div role="status" className="glass pointer-events-auto w-fit rounded-full px-4 py-2">
      <p className="text-sm text-ink-dim">{NOT_PREPARED_MESSAGE}</p>
    </div>
  );
}
