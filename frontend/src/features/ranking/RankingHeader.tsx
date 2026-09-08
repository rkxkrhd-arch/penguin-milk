"use client";

import type { ReactNode } from "react";
import { FxRateLabel } from "@/components/shell/FxRateLabel";
import { Chip } from "@/components/ui/Chip";
import { formatHhmm } from "@/lib/format";
import type { RankingTab } from "@/api/ranking";

/**
 * S8 헤더 — 제목 · 탭 · 갱신 시각 · 기준환율 (FR-004, 001 FR-015).
 *
 * <p><b>기준환율은 `FxRateLabel` 하나가 그린다</b>(001 T055가 "004 화면 배치만 남음"으로 만들어 둔 것).
 * 그 컴포넌트는 props가 없고 `useFx()`로 직접 읽으며 `환율 정보 없음`·`⚠ 지연` 배지를 스스로 처리한다.
 * 응답의 `Ranking.fx`로 같은 줄을 다시 그리지 않는다 — 표시 경로가 둘이 되고 프런트 규칙
 * (AGENTS.md §4 "환율은 `useFx()` 단일 통과 지점")과도 어긋난다.
 *
 * <p><b>갱신 시각은 서버가 준 값을 그대로 쓴다.</b> 지금 시각을 쓰면 스트림이 멈춰도 방금
 * 갱신된 것처럼 보인다 — spec Edge Cases는 "마지막 갱신 시각이 그대로 드러난다"를 요구한다.
 *
 * <p><b>탭은 알약 하나에 담겨 있다.</b> 둘은 <b>같은 축의 두 값</b>(무엇으로 겨루는가)이라 한 덩어리로
 * 보여야 한다 — 따로 떠 있으면 각자 켜고 끄는 토글 두 개로 읽힌다. 그 덩어리와 검색바가 한 줄
 * 양 끝에 앉는다: 왼쪽은 <b>목록을 좁히는 것</b>, 오른쪽은 <b>사람을 찾는 것</b>이다.
 *
 * <p><b>고를 값이 하나면 그 줄이 통째로 사라진다</b>(`showTabs`). 비로그인 방문자에게는
 * 라이벌이 없어 `라이벌` 탭을 보여 주지 않는데(FR-005), 그러면 남는 것은 `전체` 알약 하나다 —
 * 누를 곳이 하나뿐인 탭 목록은 선택이 아니라 <b>고장 난 탭</b>으로 읽힌다.
 */
export function RankingHeader({
  tab,
  onTabChange,
  updatedAt,
  rivalCount,
  showTabs = true,
  searchSlot,
}: {
  tab: RankingTab;
  onTabChange: (tab: RankingTab) => void;
  /** 서버가 준 마지막 갱신 시각. 아직 아무도 갱신하지 않았으면 null */
  updatedAt: string | null;
  /** 라이벌 탭에만 보여 준다 — `라이벌 3명` */
  rivalCount: number;
  /**
   * `전체 / 라이벌` 탭을 보여 주는가. 라이벌은 세션의 사용자에게 딸린 관계라
   * 비로그인 방문자에게는 고를 값이 `전체` 하나뿐이다 — 그때는 줄째 감춘다(FR-005).
   */
  showTabs?: boolean;
  /**
   * 탭 박스 맞은편에 놓을 것 — 지금은 유저 검색바다(`UserSearchBox`).
   * 헤더가 검색을 <b>직접</b> 그리지 않는 이유: 검색어 상태의 주인은 화면(page)이고,
   * 헤더까지 그 상태를 알면 탭·검색이 한 컴포넌트에 얽혀 따로 시험할 수 없다.
   */
  searchSlot?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-display text-2xl font-bold">랭킹</h1>
        <div className="flex flex-wrap items-center gap-2">
          {updatedAt && (
            <span className="num text-xs text-ink-faint">갱신 {formatHhmm(updatedAt)}</span>
          )}
          <FxRateLabel />
        </div>
      </div>

      {/*
        `items-start`다. 검색바가 제안 목록을 열면 그 아래로 자라는데, 가운데 정렬이면 왼쪽 탭
        박스가 목록이 열릴 때마다 아래로 내려앉는다.
      */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        {/*
          `spec/screens.md S8` — 알약은 rounded-full px-5 py-2(`Chip size="lg"`). 활성 탭은 흰 글자다.
          바깥 `glass p-1`이 둘을 한 박스로 묶는다 — 검색바와 같은 표면·같은 높이(4+8+16+8+4 = 40px)라
          한 줄에서 나란히 앉는다.

          `showTabs`가 거짓이면 이 덩어리가 통째로 빠진다 — 이유는 위 문서 주석에 있다.
        */}
        {showTabs && (
          <div className="flex items-center gap-2">
            <div
              role="tablist"
              aria-label="랭킹 범위"
              className="glass flex items-center gap-1 rounded-full p-1"
            >
              <Chip role="tab" size="lg" active={tab === "all"} onClick={() => onTabChange("all")}>
                전체
              </Chip>
              <Chip
                role="tab"
                size="lg"
                active={tab === "rivals"}
                onClick={() => onTabChange("rivals")}
              >
                라이벌
              </Chip>
            </div>
            {tab === "rivals" && (
              <span className="num text-xs text-ink-dim">라이벌 {rivalCount}명</span>
            )}
          </div>
        )}

        {/*
          좁은 화면에서는 줄이 바뀌며 검색바가 폭을 다 쓴다 — 탭 박스 옆에 끼워 넣으면
          입력칸이 닉네임 두 글자도 못 보여 주는 너비가 된다.
        */}
        {searchSlot && <div className="w-full sm:w-64">{searchSlot}</div>}
      </div>
    </header>
  );
}
