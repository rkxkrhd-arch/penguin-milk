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

export const metadata: Metadata = {
  title: "펭귄밀크 — 뉴스에서 종목까지",
  description:
    "5개국의 오늘 뉴스를 업종과 종목으로 이어 보고, 시드 ₩10,000,000으로 실제 시세에 모의 투자합니다.",
};

/**
 * 랜딩 화면 (S12 · `specs/010-landing/spec.md`).
 *
 * **스크롤을 내리면 칸이 한 번에 하나씩 넘어간다**(010 FR-017). 열 칸이다 — 히어로, 나라
 * 다섯, 흐름, 판단, 랭킹, 들어가는 길. 조작을 요구하지 않는 것이 이 화면의 성격이다: 사용자가 무엇을 누르는
 * 화면은 `/news`이고 여기는 그리로 가기 전에 무엇을 하는 서비스인지 보여 주는 자리다.
 * 2026-09-08까지 이 주소가 뉴스 지구본이었다.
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
 * **히어로와 나라 다섯 칸만 지구본을 무대로 올린다**(FR-003). 그 판단은 `LandingGlobeStage`가
 * 자기 상자를 관찰해서 하고, 흐름 칸부터는 그 상자 밖이라 지구본이 저절로 흐린 배경으로
 * 돌아간다. 칸마다 켜고 끄면 칸 사이를 지날 때 배경이 한 번 흐려졌다 다시 진해진다.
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
      <LandingIndicator />

      <LandingGlobeStage>
        <HeroGlobeSink />
        <LandingHero />
        <CountryTour />
      </LandingGlobeStage>

      <NewsToStock />
      <JudgementScene />
      <RankingScene />
      <EntryScene />
    </LandingRoot>
  );
}
