"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ApiError } from "@/api/client";
import {
  safeReturnTo,
  useConfirmNickname,
  useNicknameCheck,
  type NicknameCheck,
} from "@/lib/nickname";

/** 계약 `Nickname`의 길이 상한 — `maxLength`로 걸어 12자를 넘게 칠 수 없게 한다. */
const MAX_LENGTH = 12;

/**
 * 상태별 안내 문구. **한 상태에 한 문구**라 화면에서 조건문이 흩어지지 않는다.
 * `checking`이 빈 문구인 것은 의도다 — 타이핑 중에 문구가 깜빡이면 읽을 수 없다.
 */
const MESSAGE: Record<NicknameCheck["state"], string> = {
  empty: "",
  format: "2~12자의 한글·영문·숫자만 쓸 수 있어요",
  checking: "",
  taken: "이미 사용 중인 닉네임이에요",
  available: "사용할 수 있어요",
  error: "지금은 확인할 수 없어요 · 그대로 제출해 볼 수 있어요",
};

/**
 * 닉네임 설정 (T045, FR-003·004 · AU-01).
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
    <Suspense fallback={null}>
      <NicknameForm />
    </Suspense>
  );
}

function NicknameForm() {
  const router = useRouter();
  const returnTo = safeReturnTo(useSearchParams().get("returnTo"));
  const [nickname, setNickname] = useState("");
  const check = useNicknameCheck(nickname);
  const confirm = useConfirmNickname();

  // 서버가 최종 판정이라 `error`(검사 실패)일 때도 제출은 열어 둔다 — 검사 API 장애로
  // 가입이 막히면 안 된다. 막는 것은 확실히 안 되는 경우(형식·중복)와 아직 모르는 경우다.
  const canSubmit =
    !confirm.isPending && (check.state === "available" || check.state === "error");

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    confirm.mutate(nickname.trim(), {
      onSuccess: () => router.replace(returnTo),
    });
  };

  // 409는 "제출하는 순간 남이 먼저 확정했다" — 형식 오류가 아니라 다시 고르라는 안내다.
  const taken = confirm.error instanceof ApiError && confirm.error.status === 409;
  const failed = confirm.error instanceof ApiError && !taken ? confirm.error.message : null;

  return (
    <section className="glass mx-auto flex max-w-md flex-col gap-4 rounded-3xl p-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">닉네임 설정</h1>
        <p className="mt-1 text-sm text-ink-dim">
          랭킹과 포트폴리오에 이 이름으로 표시돼요. 확정하면 시드 1,000만원이 지급됩니다.
        </p>
      </div>

      <form onSubmit={submit} className="flex flex-col gap-3">
        <label htmlFor="nickname" className="text-sm text-ink-dim">
          닉네임
        </label>
        <input
          id="nickname"
          name="nickname"
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          maxLength={MAX_LENGTH}
          autoComplete="off"
          // 판정 결과를 스크린리더에도 연결한다 — 색과 문구만으로는 전달되지 않는다.
          aria-describedby="nickname-status"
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

        <button
          type="submit"
          disabled={!canSubmit}
          className="rounded-xl bg-neon-blue px-4 py-2.5 font-semibold text-white
                     disabled:opacity-50"
        >
          {confirm.isPending ? "확정 중…" : "시작하기"}
        </button>

        {failed && <p className="text-xs text-neon-pink">{failed}</p>}
      </form>
    </section>
  );
}

function tone(check: NicknameCheck, taken: boolean): string {
  if (taken || check.state === "taken" || check.state === "format") return "text-neon-pink";
  if (check.state === "available") return "text-neon-emerald";
  return "text-ink-faint";
}
