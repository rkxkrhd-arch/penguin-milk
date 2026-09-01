import type { components } from "./schema";

/** 계약의 Error 스키마(001 FR-028 ④) — 값의 진실은 contracts/openapi.yaml. */
export type ErrorBody = components["schemas"]["Error"];
export type ErrorCode = ErrorBody["code"];

/** 전역 이벤트 이름 — US4의 LoginDialog(T066)가 구독한다. */
export const AUTH_REQUIRED_EVENT = "auth:required";

/**
 * 서버가 준 Error 스키마를 그대로 실어 나른다.
 * `retryable`이면 호출자가 RetryCard(T060)로 그 카드만 다시 시도한다 — FR-029.
 * 화면에 보이는 문구는 `message`를 그대로 쓴다(서버가 사용자 안내 문구를 준다).
 */
/** Partial<ErrorBody>와 교차하면 code가 ErrorCode로 좁혀지므로 code만 따로 뺀다. */
type ApiErrorInit = Omit<Partial<ErrorBody>, "code"> & { code: ErrorCode | "NETWORK" };

export class ApiError extends Error {
  readonly code: ErrorCode | "NETWORK";
  readonly retryable: boolean;
  readonly requestId: string;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(status: number, body: ApiErrorInit) {
    super(body.message ?? "일시적으로 불러올 수 없습니다 · 다시 시도");
    this.name = "ApiError";
    this.status = status;
    this.code = body.code;
    this.retryable = body.retryable ?? false;
    this.requestId = body.requestId ?? "";
    this.details = body.details as Record<string, unknown> | undefined;
  }
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const hit = document.cookie
    .split("; ")
    .find((row) => row.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}

/**
 * CSRF — SecurityConfig(T018)가 CookieCsrfTokenRepository를 쓴다.
 * 상태 변경 요청에만 XSRF-TOKEN 쿠키 값을 X-XSRF-TOKEN 헤더로 옮긴다 (R-13).
 */
function csrfHeader(method: string): Record<string, string> {
  if (SAFE_METHODS.has(method)) return {};
  const token = readCookie("XSRF-TOKEN");
  return token ? { "X-XSRF-TOKEN": token } : {};
}

async function toApiError(res: Response): Promise<ApiError> {
  let body: Partial<ErrorBody> = {};
  try {
    body = (await res.json()) as Partial<ErrorBody>;
  } catch {
    // 본문이 비었거나 JSON이 아님 — 전역 핸들러를 못 거친 경로다. 상태 코드로만 판단한다.
  }
  const code = (body.code ?? (res.status === 401 ? "UNAUTHENTICATED" : "INTERNAL")) as ErrorCode;
  return new ApiError(res.status, {
    ...body,
    code,
    requestId: body.requestId ?? res.headers.get("X-Request-Id") ?? "",
  });
}

export type ApiRequestInit = Omit<RequestInit, "body"> & { body?: unknown };

/**
 * 모든 API 호출의 단일 통로.
 *  - 쿠키(SESSION) 포함
 *  - 401 UNAUTHENTICATED → 전역 이벤트, 화면은 그대로 두고 LoginDialog가 뜬다 (FR-007)
 *  - 403 NICKNAME_REQUIRED → 닉네임 화면으로 (FR-003)
 * 그 외에는 ApiError를 던지고, 호출자가 retryable을 보고 결정한다.
 */
export async function apiFetch<T>(path: string, init: ApiRequestInit = {}): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const hasBody = init.body !== undefined && init.body !== null;

  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      method,
      credentials: "include",
      headers: {
        Accept: "application/json",
        ...(hasBody ? { "Content-Type": "application/json" } : {}),
        ...csrfHeader(method),
        ...(init.headers as Record<string, string> | undefined),
      },
      body: hasBody ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    // 네트워크 자체가 끊긴 경우 — 서버 Error 스키마가 없으므로 재시도 가능으로 본다.
    throw new ApiError(0, {
      code: "NETWORK",
      message: "일시적으로 불러올 수 없습니다 · 다시 시도",
      retryable: true,
      requestId: "",
    });
  }

  if (res.ok) {
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  const error = await toApiError(res);

  if (error.status === 401 && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(AUTH_REQUIRED_EVENT, { detail: { path } }));
  }

  if (error.code === "NICKNAME_REQUIRED" && typeof window !== "undefined") {
    // useRouter를 못 쓰는 모듈이고, 여기서는 하드 내비게이션이 오히려 맞다 —
    // 닉네임이 없다는 것은 세션 전제가 바뀐 상황이라 클라이언트 상태를 통째로 새로 만든다.
    const returnTo = `${window.location.pathname}${window.location.search}`;
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/onboarding/nickname?returnTo=${encodeURIComponent(returnTo)}`);
  }

  throw error;
}

export const api = {
  get: <T>(path: string, init?: ApiRequestInit) => apiFetch<T>(path, { ...init, method: "GET" }),
  post: <T>(path: string, body?: unknown, init?: ApiRequestInit) =>
    apiFetch<T>(path, { ...init, method: "POST", body }),
  delete: <T>(path: string, init?: ApiRequestInit) => apiFetch<T>(path, { ...init, method: "DELETE" }),
};
