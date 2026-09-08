"use client";

import { Button } from "@/components/ui/Button";

/**
 * 확정이 끝난 뒤의 환영 단계 (FR-024·025).
 *
 * <p><b>이 단계는 계정이 만들어진 뒤에만 나온다.</b> 확정 요청이 성공한 자리에서만 넘어오므로
 * 여기 적힌 시드 지급은 이미 일어난 일이다. 요청 전에 보여 주면 실패했을 때 거짓말이 된다.
 *
 * <p><b>시간이 지나도 저절로 넘어가지 않는다</b>(2026-09-08 오너 결정). 예고 없이 화면이
 * 바뀌면 읽던 사람이 자기가 누른 줄 알고, 시드 지급이라는 <b>한 번만 나오는 안내</b>를 다 읽기
 * 전에 사라질 수 있다. 넘어가는 시점은 누르는 사람이 정한다.
 *
 * <p>시드 지급 안내가 여기 있는 이유: 예전에는 입력 화면 제목 아래에 있었는데, 그 자리에서는
 * <b>아직 일어나지 않은 일</b>을 완료형으로 말하고 있었고 이벤트 안내와 자리를 다투었다.
 */
export function WelcomePanel({
  nickname,
  onContinue,
}: {
  nickname: string;
  onContinue: () => void;
}) {
  return (
    // 앞의 두 단계와 같이 글을 가운데로 모은다 — 카드가 단계마다 축을 바꾸지 않는다.
    <div className="flex flex-col gap-4 text-center">
      <h2 className="font-display text-lg font-bold text-ink">반가워요</h2>

      <p className="font-display text-2xl font-bold break-all text-neon-blue">{nickname}</p>

      <p className="text-sm text-balance text-ink-dim">
        시드 <b className="text-ink">1,000만원</b>이 지급됐어요. 이제 모의 투자를 시작할 수 있어요.
      </p>

      <Button onClick={onContinue}>바로 시작하기</Button>
    </div>
  );
}
