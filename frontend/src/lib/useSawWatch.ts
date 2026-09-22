"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SAW_ITEMS, type Saw } from "@/lib/saw";

/** 아무것도 보지 않은 상태. 판정이 시작되기 전과 종목을 옮긴 직후가 이것이다. */
const NOTHING: Saw = { news: false, chart: false, volume: false, fin: false };

/** 빈 목록의 고정 참조 — 매 렌더 새 배열을 돌려주면 소비처의 의존성 배열이 매번 달라진다. */
const NO_TOPICS: readonly number[] = Object.freeze([]);

/** `sessionStorage` 키 앞머리. 종목마다 한 칸이다. */
const STORE_PREFIX = "pm.saw.";

/** 저장·복원 단위. 화면이 쓰는 모양({@link Saw})이 아니라 켜진 키의 목록으로 둔다. */
interface Watched {
  keys: Array<keyof Saw>;
  topicIds: number[];
}

const NOTHING_WATCHED: Watched = { keys: [], topicIds: [] };

export interface SawWatch {
  /** 이번 방문에서 지금까지 확인한 것. */
  readonly saw: Saw;
  /**
   * 뉴스에서 눌러서 연 토픽의 id. 누른 순서이고 중복은 접힌다.
   *
   * `saw.news`가 참이어도 비어 있을 수 있다 — 목록을 스크롤만 한 경우다(003 Assumptions).
   */
  readonly newsTopicIds: readonly number[];
  /**
   * 영역을 만지는 것으로 판정할 수 없는 항목을 직접 켠다.
   *
   * 지금은 재무 하나다 — 아래 "재무만 스스로 알린다" 참고.
   */
  readonly report: (item: keyof Saw) => void;
}

/**
 * 확인 4항목을 화면에서 판정한다 (003 FR-007·FR-029 · S15P21E103-177).
 *
 * <h4>왜 있는가</h4>
 *
 * <p>{@code OrderPanel}은 {@code saw}를 받아 주문 요청에 실어 보내는데 <b>판정해서 넘겨주는
 * 쪽이 만들어지지 않았다.</b> 그래서 기본값 {@code NOTHING_SEEN}이 그대로 쓰여 모든 주문이 네
 * 항목 전부 {@code false}로 저장됐고, 확인율이 누구에게나 0%였다. 004의 두 조항이 함께
 * 무력했다 — 자산 동점 시 2순위 비교(FR-001)와 "30% 미만은 흐리게"(FR-003·SC-004)다.
 *
 * <h4>무엇을 신호로 보나 — 스펙이 정해 두었다</h4>
 *
 * <p>003 Assumptions의 <b>확인 정보 판정 기준</b>이 그대로 여기 들어 있다.
 *
 * <ul>
 *   <li>차트 — 기간 탭 변경 · 차트 호버 (마커 클릭은 2026-09-21에 토픽 핀과 함께 빠졌다)
 *   <li>거래량 — 거래량 영역 호버 또는 탭
 *   <li>뉴스 — 관련 뉴스 항목 클릭 또는 목록 스크롤
 *   <li>재무 — 참고 지표 툴팁 1개 이상 열람
 * </ul>
 *
 * <p>같은 절이 <b>"화면이 이미 아는 상호작용만 쓰고 사용자에게 따로 묻지 않는다"</b>고
 * 못박는다. 그래서 체크박스를 두지 않고, 새 표나 열람 이벤트도 두지 않는다(FR-007).
 *
 * <p>⚠️ <b>요소가 화면에 보였는지로 판정하지 않는다.</b> 처음에는 {@code IntersectionObserver}로
 * "절반 이상 0.8초 노출"을 셌는데, 종목 상세는 세로로 길어서 주문 패널까지 내려가는 동안 네
 * 영역을 모두 지나간다. 스크롤 한 번에 네 항목이 켜지므로 확인율이 0%에서 100%로 옮겨 갈 뿐
 * <b>여전히 아무것도 가르지 못한다.</b> 노출은 의도가 아니다.
 *
 * <h4>어떻게 잡나 — 문서 하나에 위임한다</h4>
 *
 * <p>네 영역은 서로 다른 컴포넌트에 흩어져 있다. 각자에게 콜백을 내려보내면 네 곳의 props가
 * 늘고 그 사슬이 끊어져도 화면은 멀쩡해 보인다. <b>{@code data-saw} 속성으로 표시하고 문서
 * 수준에서 한 번 듣는다.</b> 이벤트가 오면 {@code closest}로 가장 가까운 표시를 찾는다.
 *
 * <p><b>{@code closest}가 겹침을 알아서 푼다.</b> 거래량 차트는 차트 섹션 <i>안에</i> 있는데,
 * 가장 가까운 표시를 집으므로 거래량을 만지면 거래량만 켜진다. 바깥의 차트까지 함께 켜지지
 * 않는다 — 상위로 거슬러 올라가며 둘 다 켜면 거래량을 본 사람이 차트도 본 것이 된다.
 *
 * <h4>스크롤에 끌려가지 않는다</h4>
 *
 * <p>마우스를 가만히 두고 화면을 굴리면 커서 아래의 요소가 계속 바뀐다. 그 경계 넘나듦을
 * 호버로 세면 <b>손을 대지 않아도 지나간 영역이 전부 켜진다</b> — 방금 걷어낸 노출 판정과
 * 같아진다. 그래서 {@code pointermove}만 듣고, <b>커서 좌표가 실제로 달라졌을 때만</b> 센다.
 * 스크롤이 만든 이벤트는 좌표가 그대로다.
 *
 * <h4>재무만 스스로 알린다</h4>
 *
 * <p>재무의 기준은 "툴팁 <b>열람</b>"이지 "지표 영역을 스쳤나"가 아니다. 영역에 표시를 붙여
 * 두면 지표 카드 위를 지나가는 것만으로 켜져 스펙보다 느슨해진다. 그래서 지표에는
 * {@code data-saw}를 붙이지 않고, 툴팁의 열림 상태를 이미 갖고 있는 {@code MetricStrip}이
 * {@link SawWatch#report}로 알린다.
 *
 * <h4>한 번 켜지면 꺼지지 않는다</h4>
 *
 * <p>차트를 보고 스크롤을 내려 주문하면 차트는 이미 화면 밖이다. 그때 꺼지면 아무도 아무것도
 * 못 본 것이 된다. <b>이번 방문에서 확인했는가</b>가 질문이고, 종목을 옮기면 처음부터 다시 센다.
 *
 * <h4>⚠️ 탭을 벗어나지 않는 한 살아 있다 (FR-029)</h4>
 *
 * <p>관련 뉴스 항목은 {@code next/link}로 <b>토픽 레포트(S3)에 나가는 링크다.</b> 즉 기사를
 * 누르는 순간 종목 상세를 떠나고, 돌아오면 이 훅이 다시 마운트된다. 메모리에만 들고 있으면
 * 그때 네 항목이 전부 초기화되므로 <b>판정이 뒤집힌다</b> — 기사를 눌러 읽고 돌아온 사람이
 * {@code 뉴스 ✗}가 되고 목록을 스크롤만 한 사람이 {@code 뉴스 ✓}가 된다. 차트·재무까지 함께
 * 날아간다.
 *
 * <p>그래서 켜질 때마다 {@code sessionStorage}에 종목별로 적고 마운트할 때 되읽는다. 탭을
 * 닫으면 사라지므로 "이 탭에서 이 종목을 보는 동안"이 단위가 된다. 서버에 보내지 않는다 —
 * 열람 기록을 서버에 두지 않는다는 FR-007의 금지는 그대로다.
 *
 * <p>저장이 막혀 있어도(사생활 보호 모드 등) 던지지 않는다. 그 경우 판정은 메모리로 돌아가고
 * 잃는 것은 "떠났다 돌아왔을 때"뿐이다.
 */
export function useSawWatch(companyId: number): SawWatch {
  /*
   * **어느 종목을 보고 켠 것인지 함께 든다.** 종목을 옮길 때 effect 본문에서 `setState`로
   * 지우면 렌더가 연쇄하고 lint가 잡는다(`AGENTS.md §8`). 값에 출처를 붙여 두면 지울 필요 없이
   * 파생으로 판정된다.
   */
  const [state, setState] = useState<{ id: number; saw: Saw; topicIds: readonly number[] }>({
    id: companyId,
    saw: NOTHING,
    topicIds: NO_TOPICS,
  });

  /*
   * 켜진 항목을 ref로도 든다. 리스너는 자기가 등록된 시점의 state를 붙들고 있어서(클로저)
   * 그 값으로 판단하면 두 항목이 거의 동시에 켜질 때 뒤엣것이 앞엣것을 지운다.
   */
  const seen = useRef<Set<keyof Saw>>(new Set());

  /** 연 토픽. `Set`이라 같은 기사를 두 번 눌러도 한 번만 남는다. */
  const topics = useRef<Set<number>>(new Set());

  /** 마지막으로 본 커서 좌표. 스크롤이 만든 이벤트를 가려내는 데 쓴다. */
  const at = useRef<{ x: number; y: number } | null>(null);

  /**
   * 켜진 것을 저장하고 화면에 반영한다.
   *
   * **저장이 먼저이고 동기다.** 기사를 누르면 곧바로 토픽 레포트로 떠나므로, 저장을 effect로
   * 미루면 언마운트가 먼저 일어나 방금 누른 기사를 잃는다.
   */
  const flush = useCallback((id: number) => {
    const topicIds = [...topics.current];
    save(id, { keys: [...seen.current], topicIds });
    setState({ id, saw: toSaw(seen.current), topicIds });
  }, []);

  const turnOn = useCallback(
    (key: keyof Saw, id: number) => {
      if (seen.current.has(key)) return;
      seen.current.add(key);
      flush(id);
    },
    [flush],
  );

  /** 기사를 열었다 — 그 정체를 담고, 뉴스는 당연히 확인한 것으로 켠다. */
  const openTopic = useCallback(
    (topicId: number, id: number) => {
      if (topics.current.has(topicId) && seen.current.has("news")) return;
      topics.current.add(topicId);
      seen.current.add("news");
      flush(id);
    },
    [flush],
  );

  const report = useCallback((item: keyof Saw) => turnOn(item, companyId), [turnOn, companyId]);

  useEffect(() => {
    const restored = load(companyId);
    seen.current = new Set(restored.keys);
    topics.current = new Set(restored.topicIds);
    at.current = null;
    // 되살릴 것이 있을 때만 건드린다 — 없는데 부르면 마운트마다 렌더가 한 번씩 더 돈다.
    if (restored.keys.length > 0 || restored.topicIds.length > 0) {
      setState({ id: companyId, saw: toSaw(seen.current), topicIds: [...topics.current] });
    }

    const onMove = (e: PointerEvent) => {
      const last = at.current;
      at.current = { x: e.clientX, y: e.clientY };
      // 첫 이벤트와 좌표가 같은 이벤트는 세지 않는다 — 손이 움직인 증거가 없다.
      if (last === null || (last.x === e.clientX && last.y === e.clientY)) return;
      const key = regionOf(e.target);
      if (key !== null) turnOn(key, companyId);
    };

    /*
     * 누르는 것과 포커스가 오는 것은 좌표를 볼 필요가 없다 — 둘 다 의도다. 터치에는 호버가
     * 없으므로 `pointerdown`이 스펙의 "탭"을 받고, `focusin`이 키보드 사용자를 받는다
     * (`ChartCursor`가 포커스를 받으면 커서를 세운다).
     */
    const onAct = (e: Event) => {
      const key = regionOf(e.target);
      if (key !== null) turnOn(key, companyId);
    };

    /*
     * **토픽 id는 `click`에서만 줍는다.** 스펙이 id를 싣는 조건으로 정한 것은 "클릭"이지
     * 호버나 포커스가 아니다(003 Assumptions). `click` 하나면 마우스·터치·키보드 Enter가 모두
     * 걸리고, 캡처 단계라 `next/link`가 화면을 옮기기 전에 우리가 먼저 적는다.
     */
    const onOpen = (e: Event) => {
      if (!(e.target instanceof Element)) return;
      const holder = e.target.closest("[data-saw-id]");
      if (holder === null) return;
      // 뉴스 목록 안의 것만 센다 — 다른 영역이 같은 속성을 쓰게 되어도 뉴스로 새지 않는다.
      if (regionOf(holder) !== "news") return;
      const topicId = Number(holder.getAttribute("data-saw-id"));
      if (!Number.isSafeInteger(topicId) || topicId <= 0) return;
      openTopic(topicId, companyId);
    };

    // 캡처 단계에서 듣는다 — 도중에 `stopPropagation()`하는 컴포넌트가 있어도 놓치지 않는다.
    document.addEventListener("pointermove", onMove, true);
    document.addEventListener("pointerdown", onAct, true);
    document.addEventListener("focusin", onAct, true);
    document.addEventListener("click", onOpen, true);
    return () => {
      document.removeEventListener("pointermove", onMove, true);
      document.removeEventListener("pointerdown", onAct, true);
      document.removeEventListener("focusin", onAct, true);
      document.removeEventListener("click", onOpen, true);
    };
  }, [companyId, turnOn, openTopic]);

  // 종목을 옮긴 직후에는 아직 지난 종목의 값이 남아 있다 — 출처가 다르면 없는 것으로 본다.
  const fresh = state.id === companyId;
  return {
    saw: fresh ? state.saw : NOTHING,
    newsTopicIds: fresh ? state.topicIds : NO_TOPICS,
    report,
  };
}

/**
 * 이벤트가 일어난 자리가 어느 확인 영역인가. 어디도 아니면 {@code null}.
 *
 * <b>가장 가까운 표시를 집는다.</b> 겹쳐 있을 때 둘 다 켜지 않으려는 것이다(위 설명 참고).
 */
function regionOf(target: EventTarget | null): keyof Saw | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest("[data-saw]");
  if (el === null) return null;
  const raw = el.getAttribute("data-saw");
  return SAW_ITEMS.find((i) => i.key === raw)?.key ?? null;
}

function toSaw(keys: ReadonlySet<keyof Saw>): Saw {
  return {
    news: keys.has("news"),
    chart: keys.has("chart"),
    volume: keys.has("volume"),
    fin: keys.has("fin"),
  };
}

/**
 * 되읽기 — **무엇이 들었든 모양을 검사하고 받는다.**
 *
 * 탭의 저장소는 사용자가 직접 고칠 수 있고 앞 버전이 쓴 값이 남아 있을 수도 있다. 모르는 키와
 * 토픽 id가 아닌 값은 버린다. 파싱이 실패해도 던지지 않는다 — 확인 판정이 화면을 죽일 이유가 없다.
 */
function load(companyId: number): Watched {
  try {
    const raw = window.sessionStorage.getItem(STORE_PREFIX + companyId);
    if (raw === null) return NOTHING_WATCHED;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return NOTHING_WATCHED;
    const { keys, topicIds } = parsed as Partial<Watched>;
    return {
      keys: (Array.isArray(keys) ? keys : []).filter(isSawKey),
      topicIds: (Array.isArray(topicIds) ? topicIds : []).filter(isTopicId),
    };
  } catch {
    return NOTHING_WATCHED;
  }
}

function save(companyId: number, watched: Watched): void {
  try {
    window.sessionStorage.setItem(STORE_PREFIX + companyId, JSON.stringify(watched));
  } catch {
    // 저장이 막혀 있어도 이번 방문의 판정은 메모리로 돈다. 잃는 것은 떠났다 돌아왔을 때뿐이다.
  }
}

/**
 * 이 탭에 남은 확인 기록을 전부 지운다 — <b>세션이 끝날 때</b> 부른다({@code lib/auth.ts}).
 *
 * <p>같은 브라우저를 쓰는 다음 사람이 앞사람이 본 차트를 자기 확인 항목으로 가져가면 안 된다.
 * {@code endSession()}이 지갑·주문 캐시를 지우는 것과 같은 이유다.
 */
export function clearSawWatch(): void {
  try {
    const store = window.sessionStorage;
    // 먼저 모으고 나중에 지운다 — 순회하면서 지우면 뒤의 것이 앞으로 당겨져 건너뛴다.
    const mine: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key !== null && key.startsWith(STORE_PREFIX)) mine.push(key);
    }
    mine.forEach((key) => store.removeItem(key));
  } catch {
    // 저장소를 쓸 수 없으면 남아 있는 것도 없다.
  }
}

function isSawKey(value: unknown): value is keyof Saw {
  return SAW_ITEMS.some((i) => i.key === value);
}

function isTopicId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}
