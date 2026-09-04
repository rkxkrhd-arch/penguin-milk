import { Check, X } from "lucide-react";
import { SAW_ITEMS, type Saw } from "@/lib/saw";

/**
 * 확인 항목 4개 체크리스트 (003 FR-009·011 · 004 FR-020).
 *
 * <p><b>"무엇을 보고 샀나"가 주문 옆에 남는 것이 이 서비스의 주장이다</b>(`plan.md §8-2` —
 * 수익률만으로 줄을 세우면 몰빵과 도박이 이긴다). 체결 결과 다이얼로그와 내 주문 목록이
 * 그 네 항목을 각자 적고 있었고 **표기까지 갈렸다**: 한쪽은 lucide `Check`/`X`, 다른 쪽은
 * `✓`/`✗` 문자였다. 후자는 글꼴이 정하는 모양이라 OS마다 크기가 다르고 `currentColor`도
 * 보장되지 않는다(`AGENTS.md §6`이 이모지를 금지한 것과 같은 이유다).
 *
 * <p><b>아이콘만으로 알리지 않는다.</b> 확인/미확인은 색과 모양이 유일한 채널이 되기 쉬워서,
 * `sr-only`로 그 사실을 글자로도 남긴다.
 */
export function SawChecklist({
  saw,
  className = "",
}: {
  saw: Saw;
  className?: string;
}) {
  return (
    <ul className={`flex flex-wrap gap-x-4 gap-y-1 text-xs ${className}`}>
      <li className="sr-only">확인한 정보</li>
      {SAW_ITEMS.map((item) => (
        <li key={item.key} className="flex items-center gap-1">
          {saw[item.key] ? (
            <Check aria-hidden className="size-3 text-neon-emerald" />
          ) : (
            <X aria-hidden className="size-3 text-ink-faint" />
          )}
          <span className={saw[item.key] ? "text-ink" : "text-ink-faint"}>{item.label}</span>
          <span className="sr-only">{saw[item.key] ? "확인" : "미확인"}</span>
        </li>
      ))}
    </ul>
  );
}
