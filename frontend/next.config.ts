import type { NextConfig } from "next";

/**
 * 개발 서버(`pnpm dev`, 3000)에는 API 프록시가 없다 — 프로덕션은 nginx가 `/api/`를 백엔드로 보낸다.
 * 그대로 두면 dev에서 모든 API 호출이 404가 되므로(001 골격 검증 중 발견) 같은 경로를 rewrite로 넘긴다.
 * 대상은 compose의 backend-blue 공개 포트(18080). 다른 곳을 보려면 BACKEND_ORIGIN으로 덮어쓴다.
 * 프로덕션 빌드에서는 넣지 않는다 — 컨테이너에서는 이 경로가 Next까지 오지 않는다.
 */
const BACKEND_ORIGIN = process.env.BACKEND_ORIGIN ?? "http://localhost:18080";

const nextConfig: NextConfig = {
  // standalone 출력은 Docker 빌드에서만 켠다(frontend/Dockerfile이 BUILD_STANDALONE=1을 준다).
  // 로컬에서 켜 두면 `next start`가 "does not work with output: standalone" 경고를 낸다.
  ...(process.env.BUILD_STANDALONE === "1" ? { output: "standalone" as const } : {}),
  reactStrictMode: true,
  async rewrites() {
    if (process.env.NODE_ENV === "production") return [];
    return [
      { source: "/api/:path*", destination: `${BACKEND_ORIGIN}/api/:path*` },
      // 구글 로그인 흐름(US1·US4) — Spring Security 표준 경로
      { source: "/oauth2/:path*", destination: `${BACKEND_ORIGIN}/oauth2/:path*` },
      { source: "/login/oauth2/:path*", destination: `${BACKEND_ORIGIN}/login/oauth2/:path*` },
    ];
  },
};

export default nextConfig;
