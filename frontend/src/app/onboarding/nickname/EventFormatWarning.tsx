"use client";

import { Button } from "@/components/ui/Button";
import { EVENT_NICKNAME_FORMAT } from "@/lib/nickname";

/**
 * 이벤트 형식이 아닌 닉네임을 확정하기 직전의 재확인 (2026-09-08 오너 결정).
 *
 * <p><b>막는 자리가 아니라 알리는 자리다.</b> 형식이 어긋나도 확정은 열려 있다 — 여기서
 * 닫아 버리면 이벤트에 참여하지 않는 사용자가 가입을 못 한다. 그래서 이 단계가 하는 일은
 * 하나뿐이다: <b>되돌릴 수 없다는 사실을 확정 전에 보여 준다.</b>
 *
 * <p>1차에는 닉네임 변경 기능이 없다(001 FR-004). "지금 아니면 못 고친다"가 이 경고의
 * 근거이므로 문구에 그대로 적는다 — 무엇을 잃는지 적지 않은 경고는 읽히지 않는다
 * (`WithdrawDialog`가 사라지는 것을 목록으로 적는 것과 같은 이유다).
 *
 * <p><b>1급 버튼은 `다시 입력`이다.</b> 확인을 받는 자리의 기본 행동은 되돌릴 수 있는 쪽이어야
 * 한다 — 눌러 놓고 후회할 수 있는 것은 `이대로 확정` 하나뿐이다.
 */
export function EventFormatWarning({
  nickname,
  pending,
  onConfirm,
  onBack,
}: {
  /** 경고 대상이 된 바로 그 값. 화면의 입력값이 아니라 이 값이 확정된다 */
  nickname: string;
  pending: boolean;
  onConfirm: () => void;
  onBack: () => void;
}) {
  return (
    // 이 단계의 글은 전부 가운데로 모은다. 제목 · 닉네임 · 두 문장이 한 덩어리로 읽히고,
    // 버튼 두 개가 폭을 반씩 나눠 갖는 아래 줄과도 축이 맞는다.
    // 버튼 안의 글자는 `buttonClass`가 이미 가운데로 두므로 여기서 다시 다루지 않는다.
    <div className="flex flex-col gap-3 text-center">
      {/*
        `neon-pink`는 악재·손실의 의미색이다(AGENTS.md §1). 되돌릴 수 없다는 경고에 쓰는 것은
        `WithdrawDialog`가 이미 하는 일이라 같은 자리다. **색만으로 알리지 않으려고** 느낌표를
        함께 둔다(§6) — 색을 못 보는 사용자에게 붉은 제목은 그냥 제목이다.
      */}
      <h2 className="font-display text-lg font-bold text-neon-pink">
        이벤트 참여 형식이 아니에요!
      </h2>

      {/*
        확정 대상 닉네임이 이 단계의 주어다. 문장 안에 넣어 두면 닉네임 길이에 따라 줄이 갈리는
        자리가 매번 달라져 문장이 읽기 어려워진다 — 그래서 빼내어 제일 크게 세운다.
        16자가 상한이라 `text-2xl`에서도 한 줄에 들어가지만, 대비 문자가 섞이면 넘칠 수 있어
        `break-all`을 함께 둔다.
      */}
      <p className="font-display text-2xl font-bold break-all text-ink">{nickname}</p>

      {/*
        400px(카드 448 − 좌우 24) 안에 한 줄로 들어가도록 문장을 줄였다. 형식 표기는
        `whitespace-nowrap`으로 묶는다 — 대괄호와 밑줄 사이에서 갈라지면 형식으로 읽히지 않는다.
        `text-balance`는 그래도 넘쳤을 때 마지막 줄에 한 낱말만 남는 것을 막는 안전장치다.
      */}
      <p className="text-sm text-balance text-ink-dim">
        <b className="whitespace-nowrap text-ink">{EVENT_NICKNAME_FORMAT}</b> 형식이 아니라 경품
        이벤트 대상에서 빠져요.
      </p>

      <p className="text-sm text-balance text-ink-dim">
        확정하면 <b className="text-ink">바꿀 수 없어요.</b> 참여하시려면 지금 고쳐 주세요.
      </p>

      <div className="mt-2 flex gap-2">
        <Button variant="outline" onClick={onConfirm} disabled={pending} className="flex-1">
          {pending ? "확정 중…" : "이대로 확정"}
        </Button>
        <Button onClick={onBack} disabled={pending} className="flex-1">
          다시 입력
        </Button>
      </div>
    </div>
  );
}
