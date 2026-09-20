"use client";

import Link from "next/link";
import type { CountryCode } from "@/api/news";
import { Tooltip } from "@/components/ui/Tooltip";
import { industryLabel } from "@/lib/industry";
import { industryFillClass } from "@/lib/industryColor";

/**
 * 업종 비율 막대 — **업종별 토픽 수를 한 줄에 담는다** (2026-09-18 오너 요청).
 *
 * <p>그전에는 두 곳이 <b>업종마다 한 행</b>을 그렸다(`IndustryStatCard`·`BriefingPanel`의
 * 업종 분포). 업종이 여섯이면 여섯 줄이라, 오너 말로 *"관심도 높은 업종이 영역 차지를 너무
 * 많이"* 했다. 조각을 한 줄에 이어 붙이면 <b>서로의 크기를 견주는 데 눈이 움직이지 않아도
 * 되고</b> 카드가 통째로 줄어든다.
 *
 * <p><b>`ui/Meter`의 `AssetMix`와 같은 구조다</b>(2026-09-08 자산 구성이 먼저 이 모양이 됐다) —
 * 한 줄 누적 막대 + 조각별 툴팁 + 아래 색 점 범례. 새로 발명한 것이 아니라 <b>이미 있는 모양을
 * 업종 토픽에 쓴 것</b>이고, 그래서 두 화면에서 같은 것으로 읽힌다. 합치지 않은 이유는 데이터가
 * 다르기 때문이다 — 저쪽은 지갑의 비중·금액(`weightPct`·`valueKrw`)이고 이쪽은 토픽 <b>건수</b>다.
 *
 * <h2>길이의 분모가 바뀌었다 — 최다 업종 대비에서 전체 합 대비로</h2>
 * <p>행으로 그리던 동안 막대 길이는 <b>최다 업종 대비</b>였다(`count / max`). 줄이 여섯일 때는
 * 그것이 맞다 — 분모가 합계면 업종이 고르게 하나씩일 때 모든 막대가 짧아져 아무것도 견줄 수
 * 없었다.
 *
 * <p><b>한 줄 누적 막대에서는 반대다.</b> 조각이 트랙을 나눠 갖는 모양이므로 분모는 합계여야
 * 하고, 그래야 조각 폭의 합이 100%가 된다. 최다 대비로 두면 조각들이 트랙을 넘치거나 남긴다.
 * <b>고르게 하나씩일 때 여섯 조각이 똑같이 1/6인 것은 사실 그대로이고</b>, 그 경우에 읽어야 할
 * 것은 길이가 아니라 "고르게 퍼져 있다"이다.
 *
 * <h2>⚠️ 건수는 색이 아니라 글자·읽음말이 지고 있다</h2>
 * <p><b>범례는 색과 이름만 준다</b>(오너 요청 — *"어떤 색상이 어떤 업종인지"*). 그러면 건수가
 * 호버로만 닿는 정보가 되는데 `AGENTS.md §6`이 그것을 금지한다. 그래서 <b>조각 자체가 초점을
 * 받고 자기 읽음말에 건수를 갖는다</b>(`반도체 6개`) — 마우스가 없어도 값에 닿는다.
 *
 * <p><b>그래서 조각이 하나뿐인 상호작용 요소다.</b> 조각과 범례가 둘 다 초점을 받으면 업종
 * 여섯에 탭 정지가 열두 번이 된다. 범례는 `aria-hidden` 장식이고, 링크도 조각이 갖는다 —
 * 행이 `LinkRow`였을 때 하던 일(스크리너로 간다)을 잃지 않으려는 것이다.
 *
 * <p>⚠️ <b>조각은 12px이라 클릭 표적이 작다.</b> 행 전체가 눌리던 것에서 줄어든 것이고, 이것이
 * 한 줄로 합치는 대가다. `AssetMix`의 조각(10px)이 이미 같은 자리에 있어 새로 생긴 절충은
 * 아니다 — 대신 툴팁이 커서가 어느 조각에 있는지 먼저 말해 준다.
 */

export interface IndustrySlice {
  /** 계약의 `Industry`. 모르는 값이면 색은 무채색, 이름은 코드가 그대로 나온다. */
  industry: string;
  /** 그 업종의 토픽 수. 0 이하는 조각을 만들지 않는다. */
  count: number;
  /**
   * 그 업종 토픽이 있는 나라 (005 FR-023).
   *
   * <p>지구본은 업종을 모르므로 서버가 준 목록을 스토어에 넣어 렌더러가 읽게 한다. 브리핑
   * 패널은 이 값을 갖지 않는다 — 그쪽은 그려진 카드를 세어 만들 뿐이고 나라는 이미 하나다.
   */
  countries?: readonly CountryCode[];
}

export function IndustryRatioBar({
  items,
  hrefFor,
  onHighlight,
}: {
  items: readonly IndustrySlice[];
  /** 조각의 목적지. 없으면 조각이 링크가 아니라 초점만 받는 칸이 된다(브리핑 패널). */
  hrefFor?: (industry: string) => string;
  /** 호버·포커스한 업종의 나라를 알린다(005 FR-023). 없으면 강조하지 않는다. */
  onHighlight?: (countries: readonly CountryCode[]) => void;
}) {
  /*
   * **0 이하인 조각은 만들지 않는다** — 폭 0짜리 조각과 이름만 있는 범례가 남는다
   * (`AssetMix`와 같은 규칙 · `screens.md §7`이 금지하는 `0`으로 채우기다).
   */
  const slices = items.filter((item) => item.count > 0);
  const total = slices.reduce((sum, item) => sum + item.count, 0);
  if (total === 0) return null;

  const clear = () => onHighlight?.([]);

  return (
    /*
      목록을 벗어나면 강조를 반드시 푼다. 조각 단위로만 처리하면 커서가 카드 밖으로 빠르게
      나갈 때 마지막 강조가 남아 지구본이 어두운 채로 굳는다(`IndustryStatCard`가 행으로
      그리던 때부터 있던 방어다).
    */
    <div className="flex w-full flex-col gap-2" onMouseLeave={clear}>
      {/*
        **`overflow-hidden`을 쓰지 않는다.** 조각이 초점을 받는 요소라 초점 테두리가 상자에
        잘린다. 양 끝은 첫·마지막 조각이 스스로 둥글게 만든다(`AssetMix`와 같은 이유).

        **조각마다 툴팁을 직접 조립하지 않는다** — `overflow`에 잘리고 `position: fixed`로도
        못 빠져나온다(`AGENTS.md §6`). 공용 `Tooltip`이 `#tooltip-root`로 포털한다.
      */}
      <div className="flex h-3 w-full rounded-full bg-line-faint/25">
        {slices.map((slice, index) => {
          const reading = `${industryLabel(slice.industry)} ${slice.count}개`;
          const enter = () => onHighlight?.(slice.countries ?? []);
          /*
            첫·마지막만 둥글다. 가운데 조각까지 둥글게 하면 조각 사이에 트랙이 비쳐
            한 줄이 아니라 알약 여섯 개로 보인다.
          */
          const shape = `h-3 w-full ${industryFillClass(slice.industry)} ${
            index === 0 ? "rounded-l-full" : ""
          } ${index === slices.length - 1 ? "rounded-r-full" : ""}`;

          return (
            <Tooltip
              key={slice.industry}
              content={reading}
              // 데이터가 정하는 기하다 — Tailwind JIT는 빌드 때 이 값을 못 본다(§0의 예외).
              anchorStyle={{ width: `${(slice.count / total) * 100}%` }}
            >
              {hrefFor ? (
                <Link
                  href={hrefFor(slice.industry)}
                  aria-label={reading}
                  className={shape}
                  onMouseEnter={enter}
                  onFocus={enter}
                  onBlur={clear}
                />
              ) : (
                /*
                  목적지가 없으면 링크가 아니다. 그래도 초점은 받아야 한다 — 건수가 이 읽음말에만
                  있으므로(위 ⚠️ 문단) 초점을 못 받으면 키보드 사용자에게 값이 사라진다.
                */
                <span
                  tabIndex={0}
                  aria-label={reading}
                  className={shape}
                  onMouseEnter={enter}
                  onFocus={enter}
                  onBlur={clear}
                />
              )}
            </Tooltip>
          );
        })}
      </div>

      {/*
        범례 — **색과 이름만**이고 접근성 트리에서 뺀다(오너 요청 · 위 ⚠️ 문단).
        건수는 조각의 읽음말이 이미 갖고 있어서 여기 두면 같은 말이 두 번 읽힌다.

        `flex-wrap`이라 폭이 좁아지면 줄이 늘어난다 — 여섯 개가 한 줄에 안 들어가는 폭
        (브리핑 패널의 460px)에서 두 줄이 되고, 그래도 여섯 행보다 짧다.
      */}
      <ul aria-hidden className="flex flex-wrap gap-x-3 gap-y-1">
        {slices.map((slice) => (
          <li key={slice.industry} className="flex items-center gap-1.5 text-xs">
            <span className={`size-2 shrink-0 rounded-full ${industryFillClass(slice.industry)}`} />
            {/*
              **이름은 2급 무채색이다**(업종색으로 칠하지 않는다) — 바로 왼쪽 점이 이미 그 색이고,
              같은 정보를 두 번 칠하면 여섯 개가 전부 유채색 글자가 되어 범례가 시끄러워진다.
              `AssetMix` 범례와 같은 판단이고, 색 점이 없는 자리에서만 글자가 색을 받는다
              (`industryTextClass` · `AGENTS.md §1`).
            */}
            <span className="text-ink-dim">{industryLabel(slice.industry)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
