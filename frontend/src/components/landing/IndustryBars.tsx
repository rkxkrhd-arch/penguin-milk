"use client";

import type { NewsGlobe } from "@/api/news";
import { Meter } from "@/components/ui/Meter";
import { industryLabel } from "@/lib/industry";

type Industry = NonNullable<NewsGlobe["industries"]>[number];

/**
 * 오늘 뉴스가 몰린 업종 — 랜딩의 흐름 절 왼쪽 (010 FR-008).
 *
 * <p>⚠️ <b>`components/news/IndustryStatCard`를 쓰지 않는 이유가 있다.</b> 그 카드는 행에
 * 호버하면 `highlight()`로 <b>그 업종 토픽이 있는 국가만 지구본에서 밝게</b> 만든다(005 FR-023).
 * 랜딩에서는 같은 지구본이 <b>스크롤이 정한 나라를 비추고 있으므로</b>(`spotlight`) 둘이
 * 초점을 다툰다 — 커서를 왼쪽 목록에 올린 순간 오른쪽 카드가 가리키는 나라가 어두워진다.
 * 그리고 그 카드는 스크리너로 가는 링크인데, 랜딩의 이 자리는 읽는 자리다.
 *
 * <p>그래서 <b>같은 데이터를 링크와 호버 없이 그리는 것</b>만 여기 둔다. 막대 길이 규칙
 * (최다 업종 대비 비율)은 그 카드와 같다 — 전체 합 대비로 하면 업종이 고를 때 모든 막대가
 * 짧아져 차이가 안 보인다.
 *
 * <p>업종 라벨은 `lib/industry`를 지난다. 화면에서 업종 이름을 다시 타이핑하지 않는다.
 *
 * <p>⚠️ <b>글자는 밤의 사다리다</b>(2026-09-10 오너 요청 ㉑). 이 막대는 흐름 칸 왼쪽에 <b>표면
 * 없이</b> 서고 그 칸의 하늘은 검정 100%다 — `ink`는 거기서 1.1:1이다. 막대의 트랙
 * (`Meter`의 `line-faint/25`)은 검정 위에서 옅지만 채움(`neon-blue`)이 값을 말하고 건수가
 * 글자로 옆에 있으므로 그대로 둔다 — `Meter`는 스물넷 화면이 함께 쓰는 것이라 랜딩이 색을
 * 덧붙이지 않는다(같은 `bg-*` 특이도라 덧붙여도 선언 순서가 이긴다, `LandingCta` 주석).
 */
export function IndustryBars({ industries }: { industries: Industry[] }) {
  if (industries.length === 0) return null;

  const max = Math.max(...industries.map((i) => i.count));

  return (
    <ul className="flex flex-col gap-1.5">
      {industries.map((item) => (
        <li key={item.industry} className="flex items-center gap-2">
          <span className="w-16 shrink-0 text-sm text-night-ink-dim">
            {industryLabel(item.industry)}
          </span>
          {/* 건수가 바로 옆에 텍스트로 있으므로 막대는 장식이다 — 접근성 트리에서 뺀다. */}
          <Meter percent={(item.count / max) * 100} className="flex-1" />
          <span className="num w-7 shrink-0 text-right text-sm text-night-ink">{item.count}</span>
        </li>
      ))}
    </ul>
  );
}
