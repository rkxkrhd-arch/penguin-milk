"use client";

import { useEffect, useState } from "react";
import { RAIL, useSideNavStore } from "@/lib/sidenav";

/** 컷인 에셋 경로 — `public/cutin/{key}.png`. 없으면 조용히 미표시(FR-018). */
const assetSrc = (key: string) => `/cutin/${key}.png`;

/**
 * 같은 조건은 하루 한 번만 (004 FR-016·R-10).
 *
 * **서버가 아니라 화면이 기억한다.** 컷인 전용 테이블·이벤트는 헌법 V로 기각됐고, 백엔드
 * `order` 패키지는 Redis 직접 접근이 막혀 있다(헌법 VI). 남은 자리가 브라우저였다 —
 * 잃어도 손해가 "컷인이 한 번 더 뜬다"뿐이라 이 정도 보장이 값에 맞는다.
 * 서버는 조건을 매번 그대로 답하고, 보여 줄지는 여기서 정한다.
 *
 * **읽기와 기록을 갈라 놓았다.** 판정은 순수한 읽기라 렌더 중에 해도 되고, 기록은 컷인이
 * 실제로 <b>다 보인 뒤</b>(자동 퇴장·클릭) 한다. 표시하는 순간 기록하면 이미지 파일이 없어
 * `onError`로 사라진 날까지 "봤다"로 세어 그날을 날린다.
 *
 * **저장이 막힌 브라우저에서는 매번 보여 준다.** 사파리 사생활 보호 모드에서 `localStorage`가
 * 던지는데, 그때 아무것도 안 띄우면 기능이 조용히 사라진다. 한 번 더 보이는 쪽이 낫다.
 */

/** 하루의 경계는 KST다 — 사용자가 사는 날짜로 "하루 1회"를 센다. */
const kstToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());

const storageKey = (cutInKey: string) => `cutin:${cutInKey}:${kstToday()}`;

/** 오늘 이 조건을 이미 보여 줬는가. 순수한 읽기다. */
function seenToday(cutInKey: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(storageKey(cutInKey)) !== null;
  } catch {
    return false;
  }
}

/** 다 보여 준 뒤 기록한다. 같은 조건의 지난 날짜 줄은 지워 저장소가 자라지 않게 한다. */
function markSeenToday(cutInKey: string): void {
  if (typeof window === "undefined") return;
  const prefix = `cutin:${cutInKey}:`;
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const existing = window.localStorage.key(i);
      if (existing?.startsWith(prefix)) window.localStorage.removeItem(existing);
    }
    window.localStorage.setItem(storageKey(cutInKey), "1");
  } catch {
    // 저장이 막혔다 — 다음에 한 번 더 보이는 것이 유일한 손해다.
  }
}

/**
 * 체결 결과 다이얼로그에만 붙는 연출 층(T066·T067, FR-016·018, screens.md S7 ②).
 *
 * <ul>
 *   <li>z-45 — 다이얼로그(40)보다 위, 전체화면(50)보다 아래</li>
 *   <li>{@code pointer-events-none} — 확인 버튼을 가리지 않는다</li>
 *   <li>1.2초 1회 슬라이드 인 후 자동 퇴장, 화면 아무 곳이나 클릭하면 즉시 제거</li>
 *   <li>{@code cutIn == null}이거나 이미지 파일이 없으면 <b>조용히</b> 아무것도 안 띄운다 —
 *       매매·다이얼로그는 정상(FR-018)</li>
 * </ul>
 */
export function CutInLayer({ cutInKey }: { cutInKey: string | null }) {
  // 컷인의 자리는 화면 좌측이 아니라 콘텐츠 좌측이다 — 아래 주석.
  const rail = useSideNavStore((s) => s.open) ? RAIL.open : RAIL.closed;
  // "끝났다"(boolean)가 아니라 **어느 컷인을 끝냈는지**를 들고 있는다.
  //
  // dev의 먼저 머지된 판은 `gone` + `seenKey` 두 상태로 렌더 중에 리셋했다("Adjusting state
  // when a prop changes"). 여기서는 상태 하나로 합쳤다 — 끝낸 키를 기억하면 새 컷인이 왔을 때
  // **되돌릴 것 자체가 없어서** 리셋 코드가 사라진다. 동작은 같다(같은 키가 연달아 오는 경우도
  // 결과 다이얼로그가 그 사이 언마운트돼 초기화된다). 두 판 중 하나를 골라야 해서 고른 것이니,
  // 리뷰에서 먼저 것이 낫다고 보면 되돌려도 된다.
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const gone = dismissedKey === cutInKey;
  // 오늘 이미 본 조건이면 여기서 걸린다(004 R-10). 판정은 서버가, 표시 이력은 화면이 갖는다.
  const alreadySeen = cutInKey !== null && seenToday(cutInKey);

  useEffect(() => {
    if (!cutInKey || alreadySeen) return;
    // 다 보인 시점에 기록한다 — 그래야 "오늘 봤다"가 실제로 본 것을 뜻한다.
    const dismiss = () => {
      markSeenToday(cutInKey);
      setDismissedKey(cutInKey);
    };
    const timer = window.setTimeout(dismiss, 1200);
    window.addEventListener("click", dismiss, { once: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("click", dismiss);
    };
  }, [cutInKey, alreadySeen]);

  if (!cutInKey || gone || alreadySeen) return null;

  return (
    // 좌측 내비 오른쪽에서 시작한다(001 FR-033). 거리는 `lib/sidenav`의 `RAIL`에서 온다 —
    // 레일이 접히고 펼쳐지게 되면서 폭이 둘이 되었다(2026-09-14).
    // 0으로 두면 컷인이 1.2초 동안 내비를 통째로 덮는다 — `pointer-events-none`이라 클릭은
    // 통과하지만 보이지 않는 것은 별개 문제다. 컷인의 자리는 화면 좌측이 아니라 콘텐츠 좌측이다.
    <div
      className={
        "pointer-events-none fixed inset-y-0 left-0 z-[45] flex items-center " + rail.inset
      }
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- 에셋 부재를 onError로 조용히 삼켜야 한다 */}
      <img
        src={assetSrc(cutInKey)}
        alt=""
        aria-hidden
        width={280}
        /*
          키프레임은 `globals.css`가 소유한다(§2-8이 이름과 값을 정한 공용 애니메이션).
          컴포넌트 안 `<style>`이던 것을 올렸다 — 전역 이름 충돌 걱정도 함께 사라진다.
          `prefers-reduced-motion`에서 애니메이션이 꺼지는 것도 그 파일이 한 곳에서 처리한다.
        */
        className="animate-cut-in w-[280px] select-none"
        onError={() => setDismissedKey(cutInKey)}
      />
    </div>
  );
}
