import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: {
    // tsconfig의 `@/*` 별칭을 vitest도 알아야 한다.
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    globals: true,
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    /*
     * `vitest.setup.ts`의 `asyncUtilTimeout`(5초)보다 넉넉해야 한다. 둘이 같거나 뒤집히면
     * `waitFor`가 무엇을 기다리다 실패했는지 말하기 전에 테스트가 먼저 죽어서, 원인을 알 수
     * 없는 시간 초과만 남는다. 기본값 5초는 그 조건을 만족하지 못한다.
     */
    testTimeout: 15_000,
  },
});
