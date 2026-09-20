import type { NextConfig } from "next";

/**
 * 개발 서버(`pnpm dev`, 3000)에는 API 프록시가 없다 — 프로덕션은 nginx가 `/api/`를 백엔드로 보낸다.
 * 그대로 두면 dev에서 모든 API 호출이 404가 되므로(001 골격 검증 중 발견) 같은 경로를 rewrite로 넘긴다.
 * 대상은 compose의 backend-blue 공개 포트(18080). 다른 곳을 보려면 BACKEND_ORIGIN으로 덮어쓴다.
 * 프로덕션 빌드에서는 넣지 않는다 — 컨테이너에서는 이 경로가 Next까지 오지 않는다.
 * 손으로 BACKEND_ORIGIN을 준 실행만 예외다(아래 `rewrites` 주석).
 */
const BACKEND_ORIGIN = process.env.BACKEND_ORIGIN ?? "http://localhost:18080";

/**
 * API 목업(MSW)을 켠 실행인가 — `pnpm dev:mock`이 `NEXT_PUBLIC_API_MOCKING=enabled`를 준다.
 */
const MOCKING = process.env.NEXT_PUBLIC_API_MOCKING === "enabled";

const nextConfig: NextConfig = {
  // standalone 출력은 Docker 빌드에서만 켠다(frontend/Dockerfile이 BUILD_STANDALONE=1을 준다).
  // 로컬에서 켜 두면 `next start`가 "does not work with output: standalone" 경고를 낸다.
  ...(process.env.BUILD_STANDALONE === "1" ? { output: "standalone" as const } : {}),
  /*
   * 목업 실행은 **빌드 디렉터리를 따로 쓴다.**
   *
   * `NEXT_PUBLIC_*`은 컴파일할 때 클라이언트 번들에 박히고, 개발 서버는 그 결과를 `.next`에
   * 캐시한다. `pnpm dev`와 `pnpm dev:mock`이 같은 디렉터리를 보면 **먼저 컴파일한 쪽의 값이
   * 남아** 목업을 켰는데도 꺼진 번들이 그대로 나간다. 실제로 그렇게 됐고, 화면은 조용히
   * 백엔드를 보고 있어서 원인을 찾는 데 한참 걸렸다.
   *
   * 둘을 동시에 띄우는 일이 드물지 않다 — 목업 화면과 실제 데이터를 나란히 놓고 보게 된다.
   */
  ...(MOCKING ? { distDir: ".next-mock" } : {}),
  reactStrictMode: true,
  async rewrites() {
    /*
     * BACKEND_ORIGIN을 명시한 실행에서는 **프로덕션 빌드에서도** 프록시를 켠다.
     *
     * 화면이 빨라졌는지는 프로덕션 빌드로 재야 한다 — 개발 서버는 요청마다 컴파일이 끼어들어
     * 숫자가 흔들린다. 그런데 조건이 `NODE_ENV` 하나뿐이면 로컬에서 `pnpm build && pnpm start`로
     * 띄운 화면은 `/api`가 전부 404라 **잴 방법이 없었다**(S15P21E103-226).
     *
     * 배포 동작은 그대로다 — `Dockerfile` 런타임 스테이지와 `docker-compose.yml`의 frontend
     * 서비스 둘 다 `NODE_ENV`·`PORT`·`HOSTNAME`만 설정하고 이 값을 주지 않는다.
     */
    if (process.env.NODE_ENV === "production" && !process.env.BACKEND_ORIGIN) return [];
    return [
      { source: "/api/:path*", destination: `${BACKEND_ORIGIN}/api/:path*` },
      // 구글 로그인 흐름(US1·US4) — Spring Security 표준 경로
      { source: "/oauth2/:path*", destination: `${BACKEND_ORIGIN}/oauth2/:path*` },
      { source: "/login/oauth2/:path*", destination: `${BACKEND_ORIGIN}/login/oauth2/:path*` },
    ];
  },
};

export default nextConfig;
