import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AreaState } from "../AreaState";
import { ApiError } from "@/api/client";
import { RETRY_MESSAGE } from "@/components/shell/RetryCard";

/**
 * `AreaState`가 002 전체의 FR-028·029 집행 지점이라 가드를 테스트로 잠근다.
 *
 * **렌더 결과가 아니라 규칙이 살아 있는지를 단언한다**(AGENTS.md §9) — 특히 오류 문구가
 * `RETRY_MESSAGE` 상수에서 오는지. 누가 `AreaState` 안에 문구를 직접 타이핑하면
 * 이 단언이 깨진다. 문구를 하드코딩해 비교하면 두 곳이 함께 틀려도 초록불이 된다.
 */

const RETRYABLE = new ApiError(503, {
  code: "INTERNAL",
  message: RETRY_MESSAGE,
  retryable: true,
  requestId: "r1",
});

const NOT_RETRYABLE = new ApiError(404, {
  code: "NOT_FOUND",
  message: RETRY_MESSAGE,
  retryable: false,
  requestId: "r2",
});

describe("AreaState", () => {
  it("로딩이면 스켈레톤만 그리고 본문을 내보내지 않는다", () => {
    render(
      <AreaState isPending skeleton={<div data-testid="skeleton" />}>
        <p>본문</p>
      </AreaState>,
    );

    expect(screen.getByTestId("skeleton")).toBeInTheDocument();
    expect(screen.queryByText("본문")).toBeNull();
  });

  it("값이 없는 실패는 그 자리에 001 RetryCard를 넣는다 — 문구는 상수 하나가 소유한다", () => {
    render(
      <AreaState
        isPending={false}
        error={RETRYABLE}
        onRetry={() => {}}
        skeleton={<div data-testid="skeleton" />}
      >
        <p>본문</p>
      </AreaState>,
    );

    expect(screen.getByText(RETRY_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /다시 시도/ })).toBeInTheDocument();
    expect(screen.queryByText("본문")).toBeNull();
    expect(screen.queryByTestId("skeleton")).toBeNull();
  });

  /**
   * ★ 배경 재조회 실패로 화면을 비우지 않는다.
   * `staleTime: 0` + `refetchOnWindowFocus`라 탭을 나갔다 오는 것만으로 재조회가 돈다.
   * 그때 한 번 끊겼다고 잘 보이던 목록을 오류 카드로 바꾸면 안 된다.
   */
  it("이미 값이 있으면 실패해도 본문을 지키고 오류 카드로 바꾸지 않는다", () => {
    render(
      <AreaState isPending={false} error={RETRYABLE} hasData skeleton={<div data-testid="skeleton" />}>
        <p>본문</p>
      </AreaState>,
    );

    expect(screen.getByText("본문")).toBeInTheDocument();
    expect(screen.queryByText(RETRY_MESSAGE)).toBeNull();
  });

  /**
   * ★ 다시 눌러도 안 되는 버튼을 주지 않는다.
   * 404는 `retryable: false`라 `queryClient`도 자동 재시도를 안 한다 — 화면만
   * 재시도를 권하면 사용자는 영원히 같은 실패를 본다.
   */
  it("재시도 불가한 실패에는 다시 시도 버튼을 붙이지 않는다", () => {
    render(
      <AreaState isPending={false} error={NOT_RETRYABLE} onRetry={() => {}}>
        <p>본문</p>
      </AreaState>,
    );

    expect(screen.getByText(RETRY_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /다시 시도/ })).toBeNull();
  });

  it("실패가 로딩보다 앞선다 — 재시도 중에 카드가 스켈레톤으로 깜빡이지 않는다", () => {
    render(
      <AreaState isPending error={RETRYABLE} skeleton={<div data-testid="skeleton" />}>
        <p>본문</p>
      </AreaState>,
    );

    expect(screen.getByText(RETRY_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByTestId("skeleton")).toBeNull();
  });

  it("빈 상태는 조건과 문구를 한 덩어리로 받는다 — 문구 없는 빈 <p>가 생길 수 없다", () => {
    render(
      <AreaState
        isPending={false}
        empty={{ when: true, message: "이 기간에 이 종목과 관련된 뉴스가 없습니다" }}
      >
        <p>본문</p>
      </AreaState>,
    );

    expect(screen.getByText("이 기간에 이 종목과 관련된 뉴스가 없습니다")).toBeInTheDocument();
    expect(screen.queryByText("본문")).toBeNull();
  });

  it("성공이면 본문만 남는다", () => {
    render(
      <AreaState isPending={false} hasData skeleton={<div data-testid="skeleton" />}>
        <p>본문</p>
      </AreaState>,
    );

    expect(screen.getByText("본문")).toBeInTheDocument();
    expect(screen.queryByTestId("skeleton")).toBeNull();
    expect(screen.queryByText(RETRY_MESSAGE)).toBeNull();
  });
});
