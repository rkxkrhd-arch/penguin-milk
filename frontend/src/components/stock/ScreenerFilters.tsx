"use client";

import { ChevronDown } from "lucide-react";
import type { ScreenerQuery } from "@/api/stocks";
import { INDUSTRY_LABEL, type Industry } from "@/lib/industry";

type Sort = NonNullable<ScreenerQuery["sort"]>;

export type { Sort };

/**
 * 스크리너 필터 — 업종 칩 · 정렬 드롭다운 (002 FR-001·FR-003 · `screens.md S6`).
 * 구 `ScreenerTabs`.
 *
 * ```
 * 주식 거래소
 * 업종 [반도체] [자동차] [석유] [금융] [통신]        정렬 [ 많이 오른 순 ▾ ]
 * ```
 *
 * 정렬은 제목 줄에 있었고 2026-09-07에 업종 칩과 **같은 줄 오른쪽**으로 내려왔다(오너 결정) —
 * 배치와 라벨 급의 근거는 `app/stocks/page.tsx`가 갖는다. 아래 §모양이 *"바로 옆 업종 칩과
 * 같은 줄에 선다"*고 적어 둔 것이 그제서야 사실이 됐다.
 *
 * ### 시장 탭이 없다 (2026-09-07 오너 결정 — FR-002와 어긋난다)
 *
 * FR-002가 *"시장 탭 `미국 / 국내`. 기본은 `국내`"*로 정해 둔 것을 걷었다. 오너의 근거는
 * **탭 구분이 읽기를 방해하고, 업종당 종목이 시장을 합쳐도 여덟 개뿐**이라는 것이다.
 * 이제 `market`을 아예 보내지 않고(`useScreener`) 두 시장이 한 그리드에 섞이며, 어느 시장인지는
 * 카드의 국기(`CompanyCard` 첫 줄)가 말한다.
 *
 * **스펙을 같은 날 고쳤다** — `screens.md §5 S6` · `spec/features.md ST-02` · `spec/plan.md §6-1`,
 * 그리고 `specs/002-stock-page/spec.md` FR-002(폐기)·FR-004는 이 코드와 같은 MR에 들어 있다.
 *
 * ⚠️ 시장이 빠지면서 **요약 줄의 `업종 평균`이 두 시장을 합친 평균**이 된다(서버가 돌려준
 * 카드들로 계산하므로 화면과 어긋나지는 않는다). 반면 정렬 뱃지의 `업종` 평균은 여전히
 * (업종, 시장)별이다(`ScreenerService.industryAverages`) — 같은 화면에 기준이 다른 두 평균이
 * 서게 됐다. **선택지 셋을 `screens.md §10` 미결로 올려 두었고 문구는 기획이 정한다.**
 *
 * ### 둘 다 드롭다운이다 (2026-09-16)
 *
 * 2026-09-07에는 **정렬만** 접혀 있었다. 업종은 *"여섯 개가 한 줄에 들어가고, 옆 업종으로
 * 옮겨 다니는 조작이라 접으면 클릭이 두 번이 된다"*는 이유로 칩이었다(오너 결정).
 *
 * **그 전제가 폭과 함께 사라졌다.** 목록이 카드 그리드에서 **280px 한 열**(종목 레일)로
 * 바뀌면서 칩 여섯 개가 세 줄이 되고, 그 세 줄이 목록에서 종목 두 개분의 높이를 먹는다.
 * `IndustryTabs`는 소비처가 없어져 걷어 냈다 — 쓰이지 않는 단계를 남기지 않는다(§10).
 *
 * 006 `SearchFilterBar`가 *"`select`가 아니라 칩인 이유"*를 적어 둔 것과 어긋나지 않는다 —
 * 그쪽은 **셋을 겹쳐 걸 수 있어** 무엇이 걸렸는지가 항상 보여야 하는 자리다(FR-005).
 *
 * ### 네이티브 `<select>`를 쓴다
 *
 * 직접 조립한 팝업은 `Tooltip`처럼 `#tooltip-root`로 포털해야 한다 — `glass`(`backdrop-filter`)
 * 조상이 `position: fixed` 자손의 컨테이닝 블록을 만들어 **`fixed`로도 `overflow`를 못 빠져
 * 나온다**(`screens.md §3` ⚠️ · AGENTS.md 툴팁 절). 네이티브 목록은 브라우저가 화면 밖에
 * 그리므로 그 문제가 아예 없고, 키보드·모바일 휠 피커·스크린리더 배선이 공짜다.
 *
 * 그래서 `components/ui/`에 드롭다운 프리미티브를 만들지 않았다 — **소비처가 이 하나**이고
 * §10이 *"두 번째 소비처가 생기는 순간이 올릴 때"*로 정해 두었다. 그때 `ui/Select`가 된다.
 *
 * ### 목록을 손으로 적지 않는다 (코드리뷰 2026-09-02)
 *
 * 처음에는 `readonly Industry[]` · `readonly {value: Sort}[]` 배열을 손으로 적어 두고
 * *"계약에서 파생시킨다"*고 주석에 써 놨다. **원소 타입만 파생이고 목록 완전성은 검사되지
 * 않았다** — 계약에 업종이 7번째로 생기면 `INDUSTRY_LABEL`(= `Record<Industry, string>`)은
 * 컴파일이 막혀 고쳐지지만, 여섯 개짜리 배열은 타입을 통과하고 **탭만 조용히 빠진다.**
 *
 * 이제 라벨 맵을 `Record<Industry|Sort, string>`으로 두고 **목록은 `Object.keys`로
 * 파생시킨다.** 계약이 값을 늘리면 맵에서 컴파일이 막히고, 맵을 채우면 컨트롤이 따라온다.
 *
 * ### 라벨의 출처
 *
 * 업종 라벨은 `lib/industry.ts`가 소유한다 — S5 헤더 칩·S1 업종별 토픽이 같은 말을 써야 한다.
 * **정렬 라벨은 FR-003이 "이 문구 그대로"로 못박았다** — 줄이거나 다듬으면 스펙 위반이다.
 */

/** FR-003 — **라벨은 이 문구 그대로.** */
const SORT_LABEL: Record<Sort, string> = {
  change: "많이 오른 순",
  volume: "평소보다 많이 거래된 순",
  per: "이익 대비 싼 순",
  revenueYoy: "잘 크고 있는 순",
};

/**
 * 맵의 키가 곧 컨트롤의 선택지다.
 *
 * `Object.keys`가 `string[]`을 주므로 단언이 필요하지만, **완전성은 맵이 보장한다** —
 * 계약에 값이 늘면 `Record`가 컴파일을 막으므로 맵을 채우지 않고 지나갈 수 없다.
 * 순서는 객체 리터럴 작성 순서를 따른다(문자열 키는 삽입 순서가 보존된다).
 */
const INDUSTRIES = Object.keys(INDUSTRY_LABEL) as Industry[];
const SORTS = Object.keys(SORT_LABEL) as Sort[];

/**
 * 기본값 — 업종은 **첫 탭**, 정렬은 FR-003이 정한 `많이 오른 순`.
 *
 * <p>업종을 상수로 적지 않고 `INDUSTRIES[0]`으로 둔 것은 <b>"첫 탭"이 정의 자체</b>이기
 * 때문이다. 둘을 따로 적어 두면 맵의 순서를 바꿀 때 기본값만 남아 <b>첫 탭이 꺼진 채로</b> 열린다.
 */
const DEFAULT_INDUSTRY: Industry = INDUSTRIES[0];
const DEFAULT_SORT: Sort = "change";

/**
 * `?sort=` 진입값을 정렬로 바꾼다. 모르는 값이면 `null`이고 부르는 쪽이 기본값으로 열어 준다.
 *
 * <p>`lib/industry.ts`의 `industryOrNull`과 <b>같은 판단이고 같은 이유다</b> — 낡은 링크가 실어 온 값을
 * 그대로 서버에 넘기면 400이 되어 목록을 통째로 잃는다. `Object.hasOwn`으로 보는 것도 같다
 * — `?sort=constructor`가 `Object.prototype`의 함수를 얻어 통과한다(`lib/lookup.ts`).
 */
function sortOrNull(raw: string | null): Sort | null {
  return raw !== null && Object.hasOwn(SORT_LABEL, raw) ? (raw as Sort) : null;
}

export { INDUSTRIES, SORTS, SORT_LABEL, DEFAULT_INDUSTRY, DEFAULT_SORT, sortOrNull };

const SORT_SELECT_ID = "screener-sort";
const INDUSTRY_SELECT_ID = "screener-industry";

/**
 * 컨트롤 하나의 옷 — 라벨 + 네이티브 `<select>` + 얹은 화살표.
 *
 * <p>정렬 하나뿐이던 것을 <b>업종 드롭다운이 생기면서</b> 꺼냈다(2026-09-16, 종목 레일).
 * 두 컨트롤이 같은 줄·같은 열에 서는데 옷을 각자 적으면 테두리 반경과 포커스 링이 갈린다 —
 * 실제로 이 레포가 활성 칩 배경 3종·취소 버튼 테두리 2종으로 겪은 것이다(`AGENTS.md` 맨 앞).
 *
 * <h3>`layout`</h3>
 * <table>
 * <tr><td>`inline`</td><td>라벨이 왼쪽. S6 스크리너 헤더 — 업종 칩과 한 줄에 선다</td></tr>
 * <tr><td>`stack`</td><td>라벨이 위, 컨트롤이 열 폭 전부. 종목 레일(280px) — `평소보다 많이
 * 거래된 순`이 라벨과 한 줄에 서면 226 + 36 = 262px으로 248px 안쪽을 넘긴다</td></tr>
 * </table>
 */
function FilterSelect<T extends string>({
  id,
  label,
  value,
  options,
  optionLabel,
  layout,
  onChange,
}: {
  id: string;
  label: string;
  value: T;
  options: readonly T[];
  optionLabel: (option: T) => string;
  layout: "inline" | "stack";
  onChange: (next: T) => void;
}) {
  const stacked = layout === "stack";

  return (
    <div className={stacked ? "" : "flex items-center gap-2"}>
      {/* 라벨은 2급 본문이다 — 캡션 급(`text-xs`·`ink-faint`)이 아니다(`page.tsx` §컨트롤 라벨) */}
      <label
        htmlFor={id}
        className={`text-sm text-ink-dim ${stacked ? "mb-1 block" : "shrink-0"}`}
      >
        {label}
      </label>
      <div className={stacked ? "relative block" : "relative"}>
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value as T)}
          className={`sheen appearance-none rounded-full border border-glass-border bg-void-2 py-1 pl-3 pr-8 text-sm text-ink transition-colors outline-none hover:border-neon-blue focus-visible:ring-2 focus-visible:ring-neon-blue ${
            stacked ? "w-full" : ""
          }`}
        >
          {options.map((option) => (
            <option key={option} value={option}>
              {optionLabel(option)}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden
          className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-dim"
        />
      </div>
    </div>
  );
}

/**
 * 정렬 드롭다운 (FR-003).
 *
 * ### 라벨을 컴포넌트가 들고 있다
 *
 * `<label htmlFor>`와 `<select id>`가 **한 파일에서 짝지어져 있어야** 끊기지 않는다. 부르는
 * 쪽이 `정렬` 텍스트를 따로 그리던 예전 배치(시장 탭 옆의 `<span>시장</span>`)를 그대로
 * 옮기면 라벨과 컨트롤이 이어지지 않아 스크린리더에서 이름 없는 콤보박스가 된다.
 * `aria-label`로 이름을 주는 방법은 쓰지 않는다 — 보이는 라벨이 있으면 그것이 이름이어야
 * 하고, `aria-label`은 보이는 값을 덮는 사고를 낸다(AGENTS.md §6).
 *
 * id가 상수인 것은 **한 화면에 정렬이 하나뿐**이라서다. 종목 레일이 자기 정렬 드롭다운을
 * 갖게 된 뒤에도 그대로인데, 레일은 `/stocks`에서 아무것도 그리지 않고(`ScreenerRail`) 카드
 * 그리드는 `/stocks/{id}`에 없어서 **둘이 같이 서는 주소가 없기 때문이다.** 한 화면에 둘이
 * 되는 날 `useId`로 바꾼다 — 그때는 `<label htmlFor>`가 앞의 컨트롤을 가리켜 조용히 어긋난다.
 *
 * ### 모양
 *
 * 옷은 아래 `FilterSelect`가 갖는다. 칩 `idle="filled"`와 같다(`border-glass-border bg-void-2` + `hover:border-neon-blue`)
 * — 바로 옆 업종 칩과 같은 줄에 서므로 다른 표면으로 보이면 안 된다. 다만 **지금 걸린 값을
 * 보여주는 자리라 글자는 1급(`text-ink`)**이다.
 *
 * `appearance-none`으로 OS 화살표를 걷고 `ChevronDown`을 얹는다 — 화살표 모양이 플랫폼마다
 * 달라 같은 화면이 다르게 보인다. 아이콘은 `pointer-events-none`이라 클릭이 `<select>`로
 * 그대로 통과한다(§7 — 높은 z가 클릭을 가져가지 않는다).
 *
 * 포커스 표시는 `ChartCursor`와 같은 `outline-none` + `focus-visible:ring`이다. 테두리 색만
 * 바꾸는 방식(`onboarding/nickname`·`WithdrawDialog`)은 `glass-border → neon-blue` 변화가 약해
 * 키보드 사용자가 어디 있는지 놓친다. **`outline-none`을 `focus-visible:ring`과 반드시 함께
 * 쓴다** — 링 없이 outline만 걷으면 키보드 사용자에게 포커스가 아예 안 보이고, 링만 얹으면
 * 브라우저 기본 링과 겹쳐 두 겹이 된다. `hover`는 마우스용이라 이 자리를 대신하지 못한다.
 */
export function SortSelect({
  value,
  layout = "inline",
  onChange,
}: {
  value: Sort;
  layout?: "inline" | "stack";
  onChange: (sort: Sort) => void;
}) {
  return (
    <FilterSelect
      id={SORT_SELECT_ID}
      label="정렬"
      value={value}
      options={SORTS}
      optionLabel={(sort) => SORT_LABEL[sort]}
      layout={layout}
      onChange={onChange}
    />
  );
}

/**
 * 업종 드롭다운 (FR-001) — 2026-09-16부터 업종을 고르는 유일한 컨트롤이다.
 *
 * <p>업종 칩(`IndustryTabs`)을 대신한다. 근거는 위 §둘 다 드롭다운이다에 있다 —
 * 칩이던 전제가 <b>목록의 폭</b>과 함께 사라졌다.
 */
export function IndustrySelect({
  value,
  layout = "stack",
  onChange,
}: {
  value: Industry;
  layout?: "inline" | "stack";
  onChange: (industry: Industry) => void;
}) {
  return (
    <FilterSelect
      id={INDUSTRY_SELECT_ID}
      label="업종"
      value={value}
      options={INDUSTRIES}
      optionLabel={(industry) => INDUSTRY_LABEL[industry]}
      layout={layout}
      onChange={onChange}
    />
  );
}
