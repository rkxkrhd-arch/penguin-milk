"use client";

import { useEffect, useState } from "react";

/** 컷인 에셋 경로 — `public/cutin/{key}.png`. 없으면 조용히 미표시(FR-018). */
const assetSrc = (key: string) => `/cutin/${key}.png`;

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
  // "끝났다"(boolean)가 아니라 **어느 컷인을 끝냈는지**를 들고 있는다.
  //
  // dev의 먼저 머지된 판은 `gone` + `seenKey` 두 상태로 렌더 중에 리셋했다("Adjusting state
  // when a prop changes"). 여기서는 상태 하나로 합쳤다 — 끝낸 키를 기억하면 새 컷인이 왔을 때
  // **되돌릴 것 자체가 없어서** 리셋 코드가 사라진다. 동작은 같다(같은 키가 연달아 오는 경우도
  // 결과 다이얼로그가 그 사이 언마운트돼 초기화된다). 두 판 중 하나를 골라야 해서 고른 것이니,
  // 리뷰에서 먼저 것이 낫다고 보면 되돌려도 된다.
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const gone = dismissedKey === cutInKey;

  useEffect(() => {
    if (!cutInKey) return;
    const dismiss = () => setDismissedKey(cutInKey);
    const timer = window.setTimeout(dismiss, 1200);
    window.addEventListener("click", dismiss, { once: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("click", dismiss);
    };
  }, [cutInKey]);

  if (!cutInKey || gone) return null;

  return (
    <div className="pointer-events-none fixed inset-y-0 left-0 z-[45] flex items-center">
      <style>{`
        @keyframes penguin-cut-in {
          0%   { opacity: 0; transform: translateX(-24%); }
          18%  { opacity: 1; transform: translateX(0); }
          78%  { opacity: 1; transform: translateX(0); }
          100% { opacity: 0; transform: translateX(-16%); }
        }
      `}</style>
      {/* eslint-disable-next-line @next/next/no-img-element -- 에셋 부재를 onError로 조용히 삼켜야 한다 */}
      <img
        src={assetSrc(cutInKey)}
        alt=""
        aria-hidden
        width={280}
        className="w-[280px] select-none"
        style={{ animation: "penguin-cut-in 1.2s ease-out 1 forwards" }}
        onError={() => setDismissedKey(cutInKey)}
      />
    </div>
  );
}
