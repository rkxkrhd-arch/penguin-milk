import { Badge } from "@/components/ui/Badge";

/**
 * **요약 준비 중** — LLM 제목·요약이 아직 없는 토픽(`fallback=true`)의 표시 (S15P21E103-184).
 *
 * <p>배치는 제목을 못 만들면 억지로 채우지 않고 `title`을 NULL로 둔다(`contracts/llm-batch.md`
 * 폴백). 백엔드가 그 자리에 대표 키워드 나열(`타이거즈 · 대구 · 라이온즈`)을 넣어 보내고
 * `fallback=true`를 함께 실어 준다. **설계대로다.** 그런데 화면은 그 사실을 어디에도 적지 않았다
 * — 제목이 문장이 아니라 단어 나열이고 요약 자리는 비어 있으니, 사용자는 고장으로 읽는다.
 * 이 이슈를 등록한 사람도 그렇게 오해해 파이프라인 결함으로 적었다가 정정했다.
 *
 * <p>그래서 두 곳에 같은 말을 붙인다: 카드(S2)와 레포트(S3)의 배지 `요약 준비 중`, 레포트의
 * 요약 자리에 한 문장. **오류가 아니라 상태다** — 문구에 `없음`·`실패`를 쓰지 않는다. T059가
 * 요약 자리를 통째로 비운 이유가 "`요약 없음` 같은 자리표시는 오류처럼 보인다"였고, 그 판단은
 * 문구에 대해서는 맞았다. 틀린 것은 **아무 말도 안 하면 더 고장처럼 보인다**는 쪽이었다.
 *
 * <p>문구는 `screens.md §7`이 소유한다(`요약 준비 중` 행). 여기서 다시 타이핑하지 않도록 상수로
 * 내보낸다(`AGENTS.md §3`).
 */
export const SUMMARY_PENDING_LABEL = "요약 준비 중";
export const SUMMARY_PENDING_MESSAGE =
  "요약이 아직 준비되지 않았습니다 · 대표 키워드와 근거 기사를 먼저 확인하세요";

/** 분류가 아니라 상태지만 좋고 나쁨이 아니다 — 의미색을 주지 않는다(`AGENTS.md §1`). */
export function SummaryPendingBadge({ className = "" }: { className?: string }) {
  return (
    <Badge tone="outline" className={className}>
      {SUMMARY_PENDING_LABEL}
    </Badge>
  );
}
