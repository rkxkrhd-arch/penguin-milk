import { countryFlag } from "@/lib/country";
import { CursorTooltip } from "@/components/ui/Tooltip";

/**
 * 국가 호버 툴팁 (T029 · FR-004).
 *
 * <p>뜨는 일과 생김새는 {@link CursorTooltip}이 한다 — 툴팁 표면은 서비스에 하나다
 * (2026-09-04 통합 · `screens.md §2-6`). 예전에는 이 파일이 알약(`rounded-full px-3`)을 직접
 * 조립하고 있어서, 같은 서비스 안에 레일·지표 툴팁(`rounded-xl`)과 모양이 다른 툴팁이 있었다.
 * 여기 남은 것은 <b>이 툴팁만 아는 것</b>뿐이다 — 국기·이름·건수를 어떻게 읽히게 쓰는가.
 *
 * <p><b>`0`과 `null`을 다르게 그린다.</b>
 * <ul>
 *   <li>`0` → `뉴스 0건` — 오늘 그 나라 뉴스가 없다</li>
 *   <li>`null` → `뉴스 —` — 조회에 실패해서 <b>모른다</b></li>
 * </ul>
 *
 * <p>모르는 값에 숫자를 쓰면 사용자가 "없다"로 읽는다(`screens.md §2-2`).
 */
export function CountryTooltip({
  code,
  name,
  topicCount,
  clientX,
  clientY,
}: {
  code: string;
  name: string;
  topicCount: number | null;
  /**
   * 커서 위치(**뷰포트 기준**).
   *
   * 예전에는 620px 무대 상자 기준의 좌표를 받아 `absolute`로 붙었다. 지구본이 뷰포트를
   * 채우게 되면서(005 FR-028) 기준 상자가 사라졌으므로 뷰포트 기준이다.
   */
  clientX: number;
  clientY: number;
}) {
  return (
    <CursorTooltip clientX={clientX} clientY={clientY}>
      <span className="flex items-center gap-2">
        <span aria-hidden>{countryFlag(code)}</span>
        <span className="font-bold text-ink">{name}</span>
        <span className="text-ink-faint">·</span>
        <span className="num text-ink-dim">
          뉴스 {topicCount === null ? "—" : `${topicCount}건`}
        </span>
      </span>
    </CursorTooltip>
  );
}
