"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

/** 트리거의 어느 쪽에 뜨나. 그쪽이 좁으면 반대쪽으로 뒤집는다. */
export type TooltipPlacement = "top" | "right";

/**
 * 패널의 **모양** — 한 줄로 흐르나, 폭이 묶인 덩어리인가.
 *
 * 하는 일이 아니라 생김새로 이름을 붙인다. `ui/`는 모양만 아는 층이고(`AGENTS.md §10`),
 * 실제로 `block`을 쓰는 것이 지표 설명 3줄과 차트 커서 읽음창 둘이라 `help`로는 후자를 못 담는다.
 */
export type TooltipVariant = "line" | "block";

/**
 * 앵커에 붙는 공용 툴팁 (`screens.md §6` 인벤토리의 `Tooltip` · 공통).
 *
 * <p><b>붙는 요소를 감싸서</b> 호버·포커스를 받고, 뜰 자리를 재서 {@link TooltipPanel}에 넘긴다.
 * 표면·포털·z는 그 패널이 갖는다 — 붙을 요소가 없는 {@link CursorTooltip}과 <b>같은 것</b>을 쓴다.
 *
 * <p><b>포털은 선택이 아니라 요구다.</b> 잘리는 상자 안에서 그리면 툴팁도 같이 잘리고
 * `position: fixed`로도 빠져나오지 못한다 — 이유는 {@link TooltipPanel}에 적어 두었다.
 *
 * <h4>보조 기술에 어떻게 전하나 — `children`의 모양이 정한다</h4>
 *
 * <p>툴팁에는 두 종류가 있고 <b>둘의 접근성 배선이 반대다.</b>
 *
 * <table>
 *   <tr><th>`children`</th><th>툴팁이 주는 것</th><th>패널</th></tr>
 *   <tr>
 *     <td>노드</td>
 *     <td>이미 트리거의 <b>이름인 말</b>(아이콘 내비의 `sr-only` 라벨)</td>
 *     <td>`aria-hidden` — 이으면 "랭킹 랭킹"으로 두 번 읽힌다</td>
 *   </tr>
 *   <tr>
 *     <td>함수 `(id) => 노드`</td>
 *     <td>이름에 <b>없는 정보</b>(지표 설명 3줄)</td>
 *     <td>받은 `id`를 트리거의 `aria-describedby`에 건다</td>
 *   </tr>
 * </table>
 *
 * <p>플래그 prop을 따로 두지 않은 이유: 두 값을 나란히 두면 <b>함수를 쓰면서 플래그를 안 켠</b>
 * 조합이 가능해지고, 그때 `aria-describedby`가 조용히 빠진다. 배선을 요청하는 방법과 배선이
 * 켜지는 조건이 같아야 어긋나지 않는다.
 *
 * <p>⚠️ <b>`aria-label`로 트리거의 이름을 덮지 않는다</b>(`AGENTS.md §6`). 툴팁은 이름을
 * 만들지 않는다 — 이름은 트리거가 `sr-only`나 `aria-label`로 이미 갖고 있고, 툴팁은 그것을
 * 눈에 보이게 하거나(위 첫 줄) 설명을 <b>덧붙일</b> 뿐이다(둘째 줄).
 *
 * <h4>여는 것은 누구인가</h4>
 *
 * <p>기본은 <b>스스로</b>다 — 호버·포커스로 열리고 `Escape`와 <b>트리거를 실제로 누를 때</b>
 * 닫힌다(WAI-ARIA가 요구하는 해제 수단). `open`을 넘기면 그때부터 <b>위가 주인</b>이고 이
 * 컴포넌트는 그리기만 한다. 형제 중 하나만 열려야 하는 자리(`MetricStrip`의 지표 7개)가
 * 그 경우다 — 각자 자기 상태를 들면 여러 패널이 겹친 채 남는다.
 */
export function Tooltip({
  content,
  placement = "top",
  variant = "line",
  open: controlledOpen,
  anchorStyle,
  children,
}: {
  content: ReactNode;
  placement?: TooltipPlacement;
  variant?: TooltipVariant;
  /** 넘기면 열림의 주인이 위로 간다. 넘기지 않으면 호버·포커스로 스스로 연다. */
  open?: boolean;
  /**
   * 감싸는 상자가 가져야 하는 **데이터가 정하는 기하** — 지금은 자산 구성 막대의 조각 폭
   * (`width: 22.66%`) 하나다(`AGENTS.md §0`의 인라인 style 예외).
   *
   * <p>필요한 이유는 아래 상자 주석의 `shrink-0`과 같다: <b>감싸면 flex 부모의 자식이
   * 트리거에서 이 상자로 바뀐다.</b> 트리거가 들고 있던 폭은 이제 상자 <b>안쪽</b>의
   * 비율이라 100%가 자기 자신을 가리키고 조각이 0으로 접힌다. 고정 스타일은 여전히
   * 트리거의 클래스로 준다 — 여기로 색·간격을 넘기지 않는다.
   */
  anchorStyle?: CSSProperties;
  children: ReactNode | ((describedBy: string | undefined) => ReactNode);
}) {
  const panelId = useId();
  const anchorRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);

  /*
   * **누른 뒤에는 다시 열리지 않는다** — 커서가 떠날 때까지.
   *
   * ⚠️ `onPointerDown`에서 닫는 것만으로는 부족하다. 마우스로 버튼을 누르면 브라우저가
   * 곧바로 **포커스를 준다**(`pointerdown` → `focus` 순서). 그러면 아래 `onFocus`가 방금 닫은
   * 것을 도로 열어 버려서, 계정 메뉴를 누르면 메뉴 위에 툴팁이 그대로 남았다.
   *
   * 상태가 아니라 ref인 것은 이 값이 렌더에 쓰이지 않기 때문이다 — state로 두면 누를 때마다
   * 렌더가 한 번 더 돈다. 커서가 떠나거나(`mouseleave`) 포커스가 옮겨 가면(`blur`) 풀린다.
   */
  const dismissed = useRef(false);

  const open = controlledOpen ?? hovered;

  const place = useCallback(() => {
    const anchor = anchorRef.current?.getBoundingClientRect();
    const panel = panelRef.current?.getBoundingClientRect();
    if (!anchor || !panel) return;

    const next = placeTooltip(
      anchor,
      panel,
      { width: window.innerWidth, height: window.innerHeight },
      placement,
    );
    // 같은 좌표면 같은 객체를 돌려준다 — 새 객체를 넣으면 렌더가 한 번 더 돈다.
    setAt((prev) => (prev && prev.left === next.left && prev.top === next.top ? prev : next));
  }, [placement]);

  /*
   * **그린 다음에 잰다.** 패널의 크기는 내용이 정하므로 붙일 자리를 미리 계산할 수 없다.
   * 그래서 첫 렌더는 `invisible`로 두고, 재고 나서 좌표를 넣는다.
   *
   * 재는 자리가 **effect가 아니라 ref 콜백**인 것은 의도다. ① effect 본문에서 곧바로
   * `setState`를 하면 렌더가 연쇄한다(`react-hooks/set-state-in-effect`가 잡는다). ② ref
   * 콜백은 노드가 붙는 커밋 단계에 돌므로 여기서 넣은 좌표는 **화면에 칠해지기 전에**
   * 반영된다 — 0,0에 한 프레임 나타났다 튀는 일이 없다. ③ 서버에서는 아예 돌지 않아
   * `useLayoutEffect`의 SSR 경고도 없다.
   */
  const measurePanel = useCallback(
    (node: HTMLDivElement | null) => {
      panelRef.current = node;
      if (node) place();
    },
    [place],
  );

  // 트리거가 움직이면 따라간다. 레일의 항목 목록처럼 **문서가 아닌 상자**가 스크롤할 수도
  // 있어서 캡처 단계로 듣는다 — 그런 스크롤 이벤트는 window까지 버블하지 않는다.
  useEffect(() => {
    if (!open) return;
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, place]);

  // `Escape`로 닫는다 — WAI-ARIA가 툴팁 해제 수단으로 요구한다. 스스로 연 것만 스스로 닫는다.
  useEffect(() => {
    if (!hovered) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHovered(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hovered]);

  return (
    <>
      {/*
        트리거를 감싸는 상자. 재는 대상이자 호버·포커스를 받는 자리다.
        `display: contents`로 두면 상자가 사라져 `getBoundingClientRect()`가 전부 0이 된다.

        React의 `onFocus`/`onBlur`는 버블하므로(DOM의 focusin/focusout에 붙는다) 안쪽 트리거가
        포커스를 받아도 여기로 온다 — 트리거에 핸들러를 심을 필요가 없다.

        ⚠️ **`shrink-0`이 필요하다.** 이 상자가 생기면서 flex 부모의 자식이 트리거에서 여기로
        바뀐다. 트리거가 들고 있던 `shrink-0`은 이제 이 상자 **안쪽**에만 걸리므로, 좌측 레일처럼
        세로가 모자랄 수 있는 컨테이너에서 상자만 눌려 트리거가 삐져나온다. 감싸는 것이 레이아웃을
        바꾸면 안 된다.
      */}
      <div
        ref={anchorRef}
        className="inline-flex shrink-0"
        style={anchorStyle}
        onMouseEnter={() => {
          dismissed.current = false;
          setHovered(true);
        }}
        onMouseLeave={() => {
          dismissed.current = false;
          setHovered(false);
        }}
        onFocus={() => {
          if (!dismissed.current) setHovered(true);
        }}
        onBlur={() => {
          dismissed.current = false;
          setHovered(false);
        }}
        // 트리거를 실제로 누르면 사라진다. 누른 뒤에도 남으면 그 자리에서 열리는 것
        // (계정 메뉴)을 툴팁이 덮는다. WAI-ARIA가 요구하는 해제 수단이기도 하다.
        onPointerDown={() => {
          dismissed.current = true;
          setHovered(false);
        }}
      >
        {typeof children === "function" ? children(open ? panelId : undefined) : children}
      </div>

      {open ? (
        <TooltipPanel
          id={panelId}
          variant={variant}
          at={at}
          measure={measurePanel}
          // 트리거의 이름을 눈에 보이게 되풀이할 뿐이면 보조 기술에서 뺀다 — 위 표.
          announced={typeof children === "function"}
        >
          {content}
        </TooltipPanel>
      ) : null}
    </>
  );
}

/**
 * 커서를 따라다니는 툴팁 — 붙을 <b>요소</b>가 없는 자리용.
 *
 * <p>배경 지구본의 국가 툴팁이 유일한 경우다(005 FR-004). 지구본은 캔버스라 나라마다 DOM
 * 요소가 있는 게 아니어서 감쌀 트리거가 없고, 좌표만 온다({@link CountryTooltip}).
 *
 * <p><b>{@link Tooltip}과 표면을 공유한다</b>(2026-09-04 통합). 예전에는 이 툴팁만 알약
 * (`rounded-full px-3`)이었고 레일·지표 툴팁은 `rounded-xl`이라, 같은 서비스 안에서 툴팁 모양이
 * 둘이었다. `screens.md §2-6`이 정한 툴팁 표면은 하나뿐이므로 그쪽으로 맞췄다.
 *
 * <p><b>보조 기술에서는 뺀다.</b> 커서로만 닿는 것이라 스크린리더 사용자에게는 도달 경로가
 * 없고, 같은 정보(나라 이름 + 뉴스 건수)를 `CountryFallbackList`가 키보드로 준다. `role="tooltip"`만
 * 남겨 두면 아무도 가리키지 않는 고아 노드가 된다.
 *
 * <p>⚠️ <b>좌표를 그대로 쓴다 — 뷰포트 가장자리에서 밀어 주지 않는다.</b> 밀려면 패널 크기를
 * 알아야 하는데, 이 툴팁은 나라를 옮겨 다니는 동안 내용이 바뀌어서 붙는 순간 한 번 재는
 * 것으로는 부족하다(`ResizeObserver`가 필요하다). 통합 시점에는 <b>모양만</b> 맞추고 따라다니는
 * 규칙은 건드리지 않았다 — 예전 동작 그대로다.
 */
export function CursorTooltip({
  clientX,
  clientY,
  variant = "line",
  children,
}: {
  /** 커서 위치 — **뷰포트 기준**이다. */
  clientX: number;
  clientY: number;
  variant?: TooltipVariant;
  children: ReactNode;
}) {
  return (
    <TooltipPanel
      variant={variant}
      // 커서의 오른쪽 **아래**. 커서가 가리키고 있는 것을 덮지 않는다.
      at={{ left: clientX + CURSOR_GAP, top: clientY + CURSOR_GAP }}
      announced={false}
    >
      {children}
    </TooltipPanel>
  );
}

/**
 * 툴팁의 <b>표면</b> — 앵커형과 커서형이 이것 하나를 같이 쓴다.
 *
 * <p>여기 모인 것이 *"툴팁은 이렇게 생겼다"*의 전부다: `screens.md §2-6`의 `glass rounded-xl`,
 * z-40 포털, 그리고 포인터를 넘기는 규칙. 새 툴팁이 생겨도 이 셋은 다시 정하지 않는다 —
 * 모양이 갈리는 것은 그렇게 시작한다(`AGENTS.md` 맨 앞 절).
 *
 * <p><b>포털이 선택이 아니라 요구다.</b> 툴팁은 트리거 밖으로 나가는데, 트리거가 잘리는 상자
 * 안에 있으면 같이 잘린다 — 좌측 레일의 항목 목록이 정확히 그 상자다(`screens.md §3` ⚠️).
 * 그리고 <b>`position: fixed`로는 빠져나오지 못한다</b>: 레일의 `glass`가 쓰는 `backdrop-filter`가
 * fixed 자손의 컨테이닝 블록을 만들어 같은 상자에 그대로 잘린다.
 *
 * <p>z는 <b>40</b>이다(`screens.md §3` — *다이얼로그 · 툴팁 40*). `#tooltip-root`가 그 값을 갖고
 * 있으므로 여기서 z를 따로 걸지 않는다. 그 루트는 `#dialog-root` <b>뒤에</b> 있다 — 같은 층에서는
 * 나중에 그려지는 쪽이 위이고, 다이얼로그 안의 트리거에도 툴팁이 붙어야 한다.
 *
 * <p><b>포인터를 가로채지 않는다.</b> 가로채면 커서가 패널에 닿는 순간 그 아래 트리거(또는
 * 지구본)의 호버가 끊겨 툴팁이 깜빡인다. `screens.md §3`의 *"z가 높다고 클릭까지 가져가면 안
 * 된다"*이기도 하다.
 */
function TooltipPanel({
  id,
  variant,
  at,
  measure,
  announced,
  children,
}: {
  id?: string;
  variant: TooltipVariant;
  /** `null`이면 아직 재기 전이라 감춰 둔다. */
  at: { left: number; top: number } | null;
  measure?: (node: HTMLDivElement | null) => void;
  /** 보조 기술이 읽어야 하나. 이름을 되풀이하는 것과 커서 툴팁은 아니다. */
  announced: boolean;
  children: ReactNode;
}) {
  // 서버에는 #tooltip-root가 없고 클라이언트에는 있다. 서버·클라이언트가 다른 값을 보는
  // 자리가 useSyncExternalStore다(`AGENTS.md §8`). 구독은 없다 — 포털 루트는 layout.tsx가
  // 항상 그리므로 마운트 후 바뀌지 않는다. `DialogShell`도 같은 모양이다.
  const root = useSyncExternalStore(NO_SUBSCRIBE, getRoot, () => null);
  if (!root) return null;

  return createPortal(
    <div
      ref={measure}
      id={id}
      role="tooltip"
      aria-hidden={announced ? undefined : true}
      // 한 번도 재지 않았으면 감춰 둔다 — `Tooltip`의 `measurePanel` 주석 참고.
      // 다시 열 때는 지난번 좌표가 남아 있지만, ref 콜백이 칠하기 전에 고쳐 준다.
      /*
        `flat`은 `glass`의 **윗변 빛만 끈다**(2026-09-17 오너 요청 — 툴팁 제외). 툴팁은 커서를
        따라 나타났다 사라지는 말풍선이라, 윗변이 빛나면 그 순간마다 카드와 같은 무게로 시선을
        끈다. 표면·모서리·그림자는 §2-6이 정한 그대로다.
      */
      className={`glass flat pointer-events-none fixed rounded-xl ${PANEL[variant]}${
        at ? "" : " invisible"
      }`}
      // 인라인 style의 허용된 예외 — **데이터가 정하는 기하**다(`AGENTS.md §0`).
      // 좌표가 런타임에 정해지므로 Tailwind 임의값으로는 쓸 수 없다.
      style={{ left: at?.left ?? 0, top: at?.top ?? 0 }}
    >
      {children}
    </div>,
    root,
  );
}

/**
 * 패널 모양 — `screens.md §2-6`.
 *
 * `block`은 §2-6이 그대로 적어 둔 값이다(`glass rounded-xl p-3 max-w-[280px]`). `line`은 한 줄
 * 이름이라 상한이 필요 없고 줄바꿈도 하지 않는다 — `랭킹`을 두 줄로 쪼갤 이유가 없다.
 *
 * ⚠️ **긴 글에 `line`을 쓰지 않는다.** `whitespace-nowrap`이라 토픽 제목처럼 긴 문장을 넣으면
 * 패널이 화면 폭을 넘도록 늘어난다. 한 줄로 끝나지 않는 것은 전부 `block`이다.
 *
 * 키가 리터럴 유니온이라 `lookup()`을 쓰지 않는다(`AGENTS.md §1`은 **문자열 키**로 맵을 조회할
 * 때의 규칙이다 — 여기서는 `MAP["constructor"]`가 올 길이 없다).
 */
const PANEL: Record<TooltipVariant, string> = {
  line: "whitespace-nowrap px-2.5 py-1.5 text-xs text-ink",
  block: "max-w-[280px] p-3 text-left",
};

const NO_SUBSCRIBE = () => () => {};

const getRoot = () => document.getElementById("tooltip-root");

/** 트리거와 패널 사이 · 뷰포트 가장자리와 패널 사이. 여백이지 간격 토큰이 아니다. */
const GAP = 8;
const MARGIN = 8;

/**
 * 커서와 패널 사이. 앵커형(`GAP`)보다 넓다 — 커서 그림 자체가 자리를 차지하므로 8px로는
 * 패널이 커서 밑에 깔린다. 통합 전 `CountryTooltip`이 쓰던 값 그대로다.
 */
const CURSOR_GAP = 14;

type Rect = { left: number; top: number; width: number; height: number };
type Size = { width: number; height: number };

/**
 * 패널을 어디에 놓을지 — **순수 함수다.**
 *
 * <p>빼 둔 이유는 두 가지다. ① 규칙을 고칠 때 볼 곳이 한 곳이다(`lib/globe/engine.ts`가 같은
 * 이유로 순수 함수다). ② jsdom은 `getBoundingClientRect()`가 전부 0이라 <b>붙는 자리를 DOM으로는
 * 검증할 수 없다</b> — 이 함수라야 테스트가 실제 규칙을 단언한다.
 *
 * <p><b>넘칠 것 같으면 뒤집고, 그래도 넘치면 민다.</b> 예전 `MetricTooltip`은 3열 그리드의 칸
 * 번호를 받아 `left-0`/`-translate-x-1/2`/`right-0`을 골랐는데(코드리뷰 2026-09-02), 그건 컨테이너가
 * 3열이라는 사실을 툴팁이 알아야 하는 방식이었다. 뷰포트를 직접 보면 호출부가 아무것도 알려
 * 주지 않아도 된다.
 */
export function placeTooltip(
  anchor: Rect,
  panel: Size,
  viewport: Size,
  placement: TooltipPlacement,
): { left: number; top: number } {
  if (placement === "right") {
    const beside = anchor.left + anchor.width + GAP;
    // 오른쪽이 좁으면 왼쪽으로 뒤집는다.
    const left = beside + panel.width > viewport.width - MARGIN
      ? anchor.left - GAP - panel.width
      : beside;

    return {
      left: clamp(left, MARGIN, viewport.width - panel.width - MARGIN),
      top: clamp(
        anchor.top + anchor.height / 2 - panel.height / 2,
        MARGIN,
        viewport.height - panel.height - MARGIN,
      ),
    };
  }

  const above = anchor.top - GAP - panel.height;
  // 위가 좁으면 아래로 뒤집는다.
  const top = above < MARGIN ? anchor.top + anchor.height + GAP : above;

  return {
    left: clamp(
      anchor.left + anchor.width / 2 - panel.width / 2,
      MARGIN,
      viewport.width - panel.width - MARGIN,
    ),
    top: clamp(top, MARGIN, viewport.height - panel.height - MARGIN),
  };
}

/**
 * 상한이 하한보다 작으면(패널이 뷰포트보다 큰 경우) **하한을 준다** — 왼쪽 위 여백에 걸쳐
 * 두는 쪽이 화면 밖으로 나가는 것보다 낫다. 인자 순서가 그 결과를 만든다.
 */
function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}
