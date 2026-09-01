import type { NextConfig } from "next";

/**
 * standalone 출력은 Docker 빌드에서만 켠다(frontend/Dockerfile이 BUILD_STANDALONE=1을 준다).
 * 로컬에서 켜 두면 `next start`가 "does not work with output: standalone" 경고를 낸다 —
 * T005가 정한 로컬 확인 절차(`npm run build && npm run start`)를 그대로 쓸 수 있게 분리한다.
 */
const nextConfig: NextConfig = {
  ...(process.env.BUILD_STANDALONE === "1" ? { output: "standalone" as const } : {}),
  reactStrictMode: true,
};

export default nextConfig;
