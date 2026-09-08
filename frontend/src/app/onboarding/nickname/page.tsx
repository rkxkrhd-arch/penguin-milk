"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/api/client";
import { Button } from "@/components/ui/Button";
import { Surface } from "@/components/ui/Surface";
import {
  EVENT_NICKNAME_GUIDE,
  EVENT_NICKNAME_PLACEHOLDER,
  EVENT_NICKNAME_PATTERN,
  NICKNAME_MAX_LENGTH,
  safeReturnTo,
  useConfirmNickname,
  useNicknameCheck,
  type NicknameCheck,
} from "@/lib/nickname";
import { EventFormatWarning } from "./EventFormatWarning";
import { StepDeck } from "./StepDeck";
import { WelcomePanel } from "./WelcomePanel";

/**
 * 카드 안에서 가로로 넘어가는 세 단계. 순서가 곧 미끄러지는 방향이다.
 *
 * <p>`warn`은 이벤트 형식이 어긋난 경우에만 지나간다. 형식을 지킨 사용자는 `input`에서
 * `welcome`으로 바로 간다.
 */
type StepKey = "input" | "warn" | "welcome";

/**
 * 상태별 안내 문구. **한 상태에 한 문구**라 화면에서 조건문이 흩어지지 않는다.
 * `checking`이 빈 문구인 것은 의도다 — 타이핑 중에 문구가 깜빡이면 읽을 수 없다.
 */
const MESSAGE: Record<NicknameCheck["state"], string> = {
  empty: "",
  format: "2~16자의 한글·영문·숫자·밑줄(_)만 쓸 수 있어요",
  checking: "",
  taken: "이미 사용 중인 닉네임이에요",
  available: "사용할 수 있어요",
  error: "지금은 확인할 수 없어요 · 그대로 제출해 볼 수 있어요",
};

/**
 * 닉네임 설정 (T045, FR-003·004 · AU-01).
 *
 * <p><b>경품 이벤트 형식은 안내하되 강제하지 않는다</b>(2026-09-08 오너 결정). MVP 테스트
 * 참가자는 `[지역]_[반]_[이름]`으로 닉네임을 짓는데, 그 형식을 제출 조건으로 걸면 이벤트에
 * 참여하지 않는 사용자가 가입을 못 한다. 그래서 조건은 입력 아래에 <b>항상</b> 적어 두고
 * (`EVENT_NICKNAME_GUIDE`), 형식이 어긋난 채 확정하려 할 때 한 번 더 묻는다
 * (`EventFormatDialog`). 두 자리 모두 되돌릴 수 없다는 사실을 근거로 삼는다 — 1차에는
 * 닉네임 변경 기능이 없다.
 *
 * <p><b>이 화면이 스텁이던 동안 `RequireAuth`의 리다이렉트가 막다른 길이었다.</b> 닉네임
 * 미확정 사용자를 여기로 보내 놓고 확정할 방법이 없었다 — 구글 인증은 끝났는데 계정이
 * 만들어지지 않아 어떤 보호 화면에도 못 들어가는 상태에 갇혔다.
 *
 * <p><b>닉네임 확정이 곧 계정 생성이다</b>(FR-024·025). 제출 성공 순간 `users` 행과 시드
 * 1,000만원이 든 `live` 지갑이 함께 만들어진다 — 그래서 "설정"이라는 말보다 무게가 있고,
 * 실패했을 때 되돌릴 것이 없도록 서버가 한 트랜잭션에서 한다.
 *
 * <p>가드를 두지 않는다. 이 화면은 <b>닉네임 미확정 세션이 부르는 유일한 경로</b>이므로
 * (`SecurityConfig`가 `ROLE_PENDING`에 열어 둔 자리) `RequireAuth`로 감싸면 자기 자신을
 * 무한히 되돌린다.
 */
export default function NicknamePage() {
  return (
    // 화면 세로를 **다 차지하는 열**이다. 이 상자가 카드 높이만큼만 높으면 카드에 아무리
    // 마진을 줘도 눈에 띄지 않는다. 나눌 여백 자체가 없기 때문이다.
    //
    // `-my-6`으로 셸 `main`의 `py-6`을 상쇄하고 안쪽에서 되돌린다. 그래야 이 열이 정확히
    // 뷰포트 높이가 되고 스크롤바가 생기지 않는다(`app/page.tsx`가 쓰는 것과 같은 방식).
    // `h-full`로 두지 않은 것은 `main`의 높이가 `min-h-screen`에서 오기 때문이다. 최소 높이만
    // 있는 부모에 대고 퍼센트 높이를 걸면 브라우저가 `auto`로 풀어 아무 일도 일어나지 않는다.
    <div className="-my-6 flex min-h-screen flex-col py-6">
      {/*
        위 4 · 아래 6으로 남는 공간을 나눈다. 가운데(5:5)보다 한 칸 위이며, 화면이 세로로
        길어져도 비율이 유지된다. 고정 픽셀로 밀어 두면 노트북과 큰 모니터에서 자리가 갈린다.
        내용이 화면보다 길어지면 두 칸이 0으로 줄고 카드는 `main`의 `py-6`만 남긴다.
      */}
      <div aria-hidden className="grow-[4] basis-0" />
      <Suspense fallback={null}>
        <NicknameForm />
      </Suspense>
      <div aria-hidden className="grow-[6] basis-0" />
    </div>
  );
}

function NicknameForm() {
  const router = useRouter();
  const returnTo = safeReturnTo(useSearchParams().get("returnTo"));
  const [nickname, setNickname] = useState("");
  const check = useNicknameCheck(nickname);
  const confirm = useConfirmNickname();
  const [step, setStep] = useState<StepKey>("input");
  // 경고 단계가 들고 있는 값. 화면의 입력값을 다시 읽지 않는 것은 **경고한 그 값이 확정되게**
  // 하기 위해서다 — 경고를 띄운 값과 확정하는 값이 갈리면 경고가 거짓말이 된다.
  const [warned, setWarned] = useState<string | null>(null);
  // 확정에 성공한 값. 환영 단계가 이 값으로 인사하고, 이 값이 있다는 것 자체가
  // **계정이 이미 만들어졌다는 뜻**이다.
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // 서버가 최종 판정이라 `error`(검사 실패)일 때도 제출은 열어 둔다 — 검사 API 장애로
  // 가입이 막히면 안 된다. 막는 것은 확실히 안 되는 경우(형식·중복)와 아직 모르는 경우다.
  const canSubmit =
    !confirm.isPending && (check.state === "available" || check.state === "error");

  const leave = useCallback(() => router.replace(returnTo), [router, returnTo]);

  // 입력 단계가 보일 때마다 입력칸에 포커스를 준다 — 들어온 직후와 `다시 입력`으로 돌아온
  // 직후가 모두 이 경우다. `autoFocus`로는 첫 마운트만 덮여서 돌아왔을 때가 빈다.
  // `StepDeck`이 단계 상자에 준 포커스보다 나중에 돌아 이 쪽이 이긴다(자식 효과가 먼저다).
  useEffect(() => {
    if (step === "input") inputRef.current?.focus();
  }, [step]);

  // **확정이 끝난 뒤에만 환영 단계로 넘어간다.** 먼저 넘어가 놓고 뒤에서 요청을 보내면
  // 실패했을 때 "지급됐어요"를 이미 보여 준 뒤가 된다. 실패하면 입력 단계로 돌려보내는데,
  // 409("남이 먼저 확정했다") 안내가 그 단계의 상태 줄에 뜨기 때문이다.
  const send = (value: string) =>
    confirm.mutate(value, {
      onSuccess: () => {
        setConfirmed(value);
        setStep("welcome");
      },
      onError: () => setStep("input"),
    });

  // 이벤트 형식이 아니면 한 단계 더 거친다 — **막지 않는다**(2026-09-08 오너 결정).
  // 이벤트에 참여하지 않는 사용자도 가입해야 하므로 `canSubmit`은 이 판정을 보지 않는다.
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    const value = nickname.trim();
    if (!EVENT_NICKNAME_PATTERN.test(value)) {
      setWarned(value);
      setStep("warn");
      return;
    }
    send(value);
  };

  // 409는 "제출하는 순간 남이 먼저 확정했다" — 형식 오류가 아니라 다시 고르라는 안내다.
  const taken = confirm.error instanceof ApiError && confirm.error.status === 409;
  const failed = confirm.error instanceof ApiError && !taken ? confirm.error.message : null;

  const input = (
    // 경고 단계와 같이 글을 가운데로 모은다. 입력칸의 글자도 함께 가운데로 가는데, 닉네임은
    // 짧아서 치는 동안 흔들리지 않고 카드 전체가 한 축으로 읽힌다.
    <div className="flex flex-col gap-4 text-center">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">닉네임 설정</h1>
        <p className="mt-1 text-sm text-ink-dim">랭킹과 포트폴리오에 이 이름으로 표시돼요.</p>

        {/*
          경품 이벤트 조건은 **확정 전에** 보여야 한다 — 1차에는 닉네임을 바꿀 수 없어서
          확정한 뒤에 알면 늦는다. 판정이 아니라 규칙이라 `role="status"`가 아니고, 입력의
          `aria-describedby`에 이어 두어 포커스했을 때 함께 읽힌다.
          형식 표기만 1급으로 올린다 — 이 문장에서 사용자가 옮겨 적어야 하는 부분이다.
        */}
        <p id="nickname-event-guide" className="mt-2 text-sm text-ink-dim">
          {EVENT_NICKNAME_GUIDE.lead}{" "}
          <b className="text-ink">{EVENT_NICKNAME_GUIDE.format}</b>{" "}
          {EVENT_NICKNAME_GUIDE.tail}
        </p>
      </div>

      <form onSubmit={submit} className="flex flex-col gap-3">
        {/*
          보이는 라벨이 없으므로 접근 가능한 이름은 `aria-label`이 갖는다(AGENTS.md §6 ·
          `UserSearchBox`와 같은 방식). placeholder는 이름이 될 수 없다 — 한 글자만 쳐도
          사라지므로 그때부터 이 입력이 무엇을 받는 칸인지 알 방법이 없어진다.
        */}
        <input
          ref={inputRef}
          id="nickname"
          name="nickname"
          aria-label="닉네임"
          // placeholder는 **예시**다. 이 칸이 무엇을 받는지는 `aria-label`이 말한다 —
          // 예시를 이름 자리에 두면 스크린리더가 이 입력을 `예: 부울경_4반_우재현`이라고 읽는다.
          placeholder={EVENT_NICKNAME_PLACEHOLDER}
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          maxLength={NICKNAME_MAX_LENGTH}
          autoComplete="off"
          // 판정 결과를 스크린리더에도 연결한다 — 색과 문구만으로는 전달되지 않는다.
          aria-describedby="nickname-status nickname-event-guide"
          aria-invalid={check.state === "format" || check.state === "taken" || taken}
          className="rounded-xl border border-line-faint bg-void-2 px-3 py-2.5 text-ink
                     outline-none focus:border-neon-blue"
        />

        {/* aria-live로 두면 판정이 바뀔 때마다 읽어 준다. 자리는 항상 차지해 레이아웃이 안 튄다. */}
        <p
          id="nickname-status"
          role="status"
          aria-live="polite"
          className={"min-h-5 text-xs " + tone(check, taken)}
        >
          {taken ? "이미 사용 중인 닉네임이에요 · 다시 골라 주세요" : MESSAGE[check.state]}
        </p>

        <Button type="submit" disabled={!canSubmit}>
          {confirm.isPending ? "확정 중…" : "시작하기"}
        </Button>

        {failed && <p className="text-xs text-neon-pink">{failed}</p>}
      </form>
    </div>
  );

  // **지나온 단계만 묶음에 넣는다.** 셋을 늘 두면 이벤트 형식을 지킨 사용자에게도 경고 단계가
  // 사이에 끼어, 입력에서 환영으로 갈 때 경고가 눈앞을 스쳐 지나간다. 뒤로 돌아왔을 때
  // 경고를 남겨 두는 것은 그것이 **밀려 나가는 모습**을 보여야 하기 때문이다.
  const steps = [
    { key: "input", label: "닉네임 입력", node: input },
    ...(warned === null
      ? []
      : [
          {
            key: "warn",
            label: "이벤트 형식 안내",
            node: (
              <EventFormatWarning
                nickname={warned}
                pending={confirm.isPending}
                onConfirm={() => send(warned)}
                onBack={() => setStep("input")}
              />
            ),
          },
        ]),
    ...(confirmed === null
      ? []
      : [
          {
            key: "welcome",
            label: "시작 안내",
            node: <WelcomePanel nickname={confirmed} onContinue={leave} />,
          },
        ]),
  ];

  return (
    <Surface as="section" radius="lg" pad="lg" className="mx-auto max-w-md">
      <StepDeck steps={steps} active={step} />
    </Surface>
  );
}

function tone(check: NicknameCheck, taken: boolean): string {
  if (taken || check.state === "taken" || check.state === "format") return "text-neon-pink";
  if (check.state === "available") return "text-neon-emerald";
  return "text-ink-faint";
}
