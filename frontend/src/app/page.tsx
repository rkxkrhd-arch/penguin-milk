import type { Metadata } from "next";
import { CountryTour } from "@/components/landing/CountryTour";
import { EntryScene } from "@/components/landing/EntryScene";
import { HeroGlobeSink } from "@/components/landing/HeroGlobeSink";
import { JudgementScene } from "@/components/landing/JudgementScene";
import { LandingGlobeStage } from "@/components/landing/LandingGlobeStage";
import { LandingHero } from "@/components/landing/LandingHero";
import { LandingIndicator } from "@/components/landing/LandingIndicator";
import { LandingRoot } from "@/components/landing/LandingRoot";
import { NewsToStock } from "@/components/landing/NewsToStock";
import { RankingScene } from "@/components/landing/RankingScene";
import { SignedInRedirect } from "@/components/landing/SignedInRedirect";

export const metadata: Metadata = {
  title: "펭귄밀크 · 뉴스로 배우는 모의투자",
  description:
    "5개국의 오늘 뉴스를 업종과 종목으로 이어 보고, 시드 ₩10,000,000으로 실제 시세에 모의 투자합니다.",
};

/**
 * 랜딩 화면 (S12 · `specs/010-landing/spec.md`).
 *
 * **스크롤을 내리면 칸이 한 번에 하나씩 넘어간다**(010 FR-017). 여섯 칸이다 — 히어로, 나라,
 * 흐름, 판단, 랭킹, 들어가는 길. 2026-09-08까지 이 주소가 뉴스 지구본이었다.
 *
 * **읽는 화면이지만 한 곳은 누른다**(2026-09-09 오너 요청 ⑲). 나라 칸의 왼쪽 목록이 그곳이다 —
 * 그전에는 나라마다 칸이 하나씩이어서 열 칸 중 다섯이 나라였고, **단계가 너무 깊다**는 판단으로
 * 한 칸에 모으면서 나라를 고르는 일을 그 목록이 받았다. 그 하나를 뺀 나머지는 여전히 내리면
 * 재생되는 것뿐이다 — 본격적인 조작은 `/news`가 갖는다.
 *
 * **스냅 선언은 문서 루트에 있다**(`LandingRoot` → `globals.css`). 스크롤 컨테이너가 선언해야
 * 하고 이 서비스의 스크롤 주인은 문서다(001 FR-032). 랜딩을 떠나면 그 표시를 지운다 —
 * 남기면 앱 화면 전체가 칸 단위로 튄다.
 *
 * **어디쯤 왔는지는 인디케이터가 말한다**(`LandingIndicator`). 점이 아니라 앵커 링크라
 * 자바스크립트가 없어도 그 칸으로 갈 수 있다.
 *
 * **전역 내비가 없고 상단 바가 그 자리를 갖는다**(FR-016 · `ShellFrame`). 그래서 이 화면은
 * 셸이 정한 최대 폭과 여백을 물려받지 않고 폭을 자기가 정한다.
 *
 * **서버 컴포넌트다.** 이 파일이 하는 일은 칸을 순서대로 놓는 것뿐이고, 조회하거나 관찰자를
 * 다는 칸만 자기 파일에서 클라이언트로 내려간다(`AGENTS.md §8`).
 *
 * **여섯 칸 전부가 지구본을 무대로 올린다**(FR-003 · 2026-09-11 오너 요청 ㉙). `LandingGlobeStage`가
 * 그 선언을 갖고, 랜딩을 떠날 때 흐린 배경으로 되돌린다. 무대의 범위는 2026-09-09에 두 칸
 * (히어로·나라)에서 다섯 칸으로(요청 ㉑), 2026-09-11에 여섯 칸으로(요청 ㉙) 늘었다 — 두 번 다 같은 증상이
 * 이유였다. **하늘이 검정인 칸에서 지구본을 16%로 내리면 지구본이 사라져 보인다.** 2026-09-09에는
 * 셋째 칸부터 물러나는 것이 밝은 하늘 위에서 **지구본과 내용 사이에 낀 흰 막**으로 읽혔고,
 * 요청 ㉙에서는 마지막 칸의 지구본이 검정 하늘과 40% 스크림 아래에서 **배경보다 뒤에 있는
 * 것처럼** 읽혔다(그 칸의 하늘이 요청 ㉓으로 대낮에서 검정이 되었기 때문이다).
 *
 * **첫 칸에서는 그 지구본이 화면 아래에 잠겨 있다**(FR-003a · `HeroGlobeSink`). 첫 화면의
 * 주어는 소개 문구이고, 지구본은 아래에서 다음 칸을 예고하는 그림이다. 나라 칸으로 넘어가면
 * 올라온다 — **그때가 지구본이 주어가 되는 자리다.**
 *
 * ⚠️ **여기에 지구본 조작판을 두지 않는다**(FR-005). 그 판은 `touch-action: none`을 걸어야
 * 드래그를 받는데, 스크롤로 읽는 화면에 두면 **좁은 폭에서 지구본 위를 문질러도 화면이
 * 스크롤되지 않는다.** 돌려 보는 즐거움은 `/news`가 갖는다.
 */
export default function LandingPage() {
  return (
    <LandingRoot className="flex flex-col">
      {/*
        이미 들어온 사람은 이 화면에 머물지 않는다 — `/news`로 보낸다(2026-09-14 오너 요청).
        아무것도 그리지 않으므로 아래 칸들의 배치에 끼어들지 않는다.
      */}
      <SignedInRedirect />
      <LandingIndicator />

      <LandingGlobeStage>
        <HeroGlobeSink />
        <LandingHero />
        <CountryTour />
        <NewsToStock />
        <JudgementScene />
        <RankingScene />
        <EntryScene />
      </LandingGlobeStage>
    </LandingRoot>
  );
}
