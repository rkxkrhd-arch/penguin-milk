import { SectionCard } from "@/components/ui/Surface";

/**
 * 해설 (009 FR-049-A · S82 · SC-018) — **채점 화면에서만** 그린다.
 *
 * <p>진행 중에 보이면 그 시점에 알 수 없던 정보가 새는 것이라 as-of 게이트가 지키려는 것이 함께
 * 무너진다. 그래서 이 컴포넌트를 부르는 곳은 `app/replay/runs/[runId]`(채점) 하나뿐이고, 주차 화면
 * 응답(`ReplayWeek`)에는 `commentary` 필드 자체가 없다 — `WeekScreen.test`가 그것을 굳힌다.
 *
 * <p>해설은 <b>정답이 아니라 무슨 일이 있었는지</b>다(FR-049-A). 잘잘못은 사용자가 자기 결과와
 * 벤치마크를 견줘 판단한다 — 아래 한 줄이 그 뜻을 미리 말한다.
 */
export function Commentary({ commentary }: { commentary: string }) {
  return (
    <SectionCard title="해설">
      <p className="whitespace-pre-line text-sm text-ink">{commentary}</p>
      <p className="mt-3 text-xs text-ink-faint">
        그 구간에 실제로 무슨 일이 있었는지를 적은 글입니다. 정답이 아니며, 판단은 아래 벤치마크와 견줘
        스스로 합니다.
      </p>
    </SectionCard>
  );
}
