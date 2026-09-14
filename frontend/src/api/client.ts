import type { components } from "./schema";

/** 계약의 Error 스키마(001 FR-028 ④) — 값의 진실은 contracts/openapi.yaml. */
export type ErrorBody = components["schemas"]["Error"];
export type ErrorCode = ErrorBody["code"];

/** 전역 이벤트 이름 — US4의 LoginDialog(T066)가 구독한다. */
export const AUTH_REQUIRED_EVENT = "auth:required";

/**
 * `auth:required`에 실리는 것.
 *
 * <p><b>`reason`이 있는 이유는 다이얼로그를 닫을 수 있게 하기 위해서다</b>(AU-06).
 *
 * <ul>
 *   <li><b>`action`</b> — 사용자가 방금 요구했다. 보호 라우트로 들어갔거나(`RequireAuth`),
 *       로그인이 필요한 버튼을 눌렀다(`useRequireLogin`). <b>언제나 연다.</b></li>
 *   <li><b>`response`</b> — 배경 요청이 401을 받았다. 사용자가 아무것도 누르지 않았을 수
 *       있으므로 <b>한 번 닫은 사람에게는 다시 들이밀지 않는다</b>({@link ../components/shell/LoginDialog}).</li>
 * </ul>
 *
 * <p>가르지 않았을 때 실제로 이렇게 됐다 — `refetchInterval`이 걸린 쿼리가 401을 받으면
 * 주기마다 이 이벤트가 나가고, 닫아 둔 다이얼로그가 그때마다 다시 열렸다. `useFx()`는 60초,
 * `useOrderPreview()`는 5초다. 사용자가 닫는 것보다 빨리 돌아온다.
 */
export type AuthRequiredDetail = {
  reason: "action" | "response";
  /** 로그인 후 돌아갈 곳. 없으면 LoginDialog가 지금 화면을 쓴다. */
  returnTo?: string;
  /** `response`일 때 401을 받은 경로 — 디버깅용이고 화면은 쓰지 않는다. */
  path?: string;
  /**
   * **구글 인증은 끝났고 닉네임만 남았나** (S15P21E103-237).
   *
   * <p>참이면 다이얼로그가 로그인이 아니라 닉네임을 안내한다. 이 값이 없던 동안에는 이미
   * 로그인한 사람에게도 `구글로 로그인`이 나갔고, 그 버튼은 인증을 다시 돌려 제자리로
   * 데려왔다. 막는 판정은 `useRequireLogin`이 그대로 하고 이 값은 **무슨 말을 할지**만 가른다.
   */
  needsNickname?: boolean;
};

/** 백엔드 OAuth2SuccessHandler.NICKNAME_PATH와 같은 값이어야 한다. */
const NICKNAME_PATH = "/onboarding/nickname";

/**
 * 403 NICKNAME_REQUIRED를 받았을 때 어디로 보낼지. `null`이면 보내지 않는다.
 *
 * <p>닉네임 화면에서는 보내지 않는다 — 이미 목적지다. 거기서 또 보내면 지금 URL이 returnTo로
 * 한 겹 더 감싸이고, 같은 화면이 다시 같은 403을 받아 무한히 돈다. 퍼센트 인코딩이 겹쳐
 * URL 길이가 매번 두 배가 된다(배포에서 50겹까지 쌓였다).
 *
 * <p>애초에 닉네임 미확정 세션으로 보호 API를 부르지 않는 것이 먼저다(Header.tsx의 `useWallet`).
 * 이건 그걸 놓친 호출이 하나라도 생겼을 때 <b>루프만은</b> 막는 마지막 방어선이다.
 *
 * <p>판단을 이동에서 떼어 낸 이유: jsdom이 `location.assign`을 가로채지 못해
 * (`Cannot redefine property`) 순수 함수로 두지 않으면 이 규칙을 테스트할 수 없다.
 */
export function nicknameRedirectTarget(pathname: string, search: string): string | null {
  if (pathname === NICKNAME_PATH) return null;
  return `${NICKNAME_PATH}?returnTo=${encodeURIComponent(`${pathname}${search}`)}`;
}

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
    // `response` — 여기는 **응답을 보고** 쏘는 자리다. 폴링·창 포커스 재조회처럼 사용자가
    // 누르지 않은 요청도 여기로 들어오므로 다이얼로그를 닫은 사람에게는 다시 뜨지 않는다.
    const detail: AuthRequiredDetail = { reason: "response", path };
    window.dispatchEvent(new CustomEvent(AUTH_REQUIRED_EVENT, { detail }));
  }

  if (error.code === "NICKNAME_REQUIRED" && typeof window !== "undefined") {
    const target = nicknameRedirectTarget(window.location.pathname, window.location.search);
    if (target !== null) {
      // useRouter를 못 쓰는 모듈이고, 여기서는 하드 내비게이션이 오히려 맞다 —
      // 닉네임이 없다는 것은 세션 전제가 바뀐 상황이라 클라이언트 상태를 통째로 새로 만든다.
      window.location.assign(target);
    }
  }

  throw error;
}

export const api = {
  get: <T>(path: string, init?: ApiRequestInit) => apiFetch<T>(path, { ...init, method: "GET" }),
  post: <T>(path: string, body?: unknown, init?: ApiRequestInit) =>
    apiFetch<T>(path, { ...init, method: "POST", body }),
  delete: <T>(path: string, init?: ApiRequestInit) => apiFetch<T>(path, { ...init, method: "DELETE" }),
};
