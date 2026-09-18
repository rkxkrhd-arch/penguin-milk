import { spawn } from "node:child_process";
import { createRequire } from "node:module";

/**
 * `pnpm dev:mock` — API 목업(MSW)을 켠 개발 서버.
 *
 * <p><b>왜 스크립트 파일인가.</b> `NEXT_PUBLIC_API_MOCKING=enabled next dev`처럼 앞에 붙이는
 * 문법은 POSIX 셸에서만 동작한다. 이 레포는 Windows에서도 돌고, 거기서 pnpm은 스크립트를
 * `cmd.exe`로 실행하므로 그 줄이 그대로 실패한다. `cross-env`를 넣는 방법도 있지만 개발
 * 편의 하나에 의존성을 늘리지 않았다.
 *
 * <p><b>`next`를 PATH에서 찾지 않는다.</b> `node scripts/dev-mock.mjs`로 곧장 실행하면 pnpm이
 * 깔아 주는 `node_modules/.bin`이 PATH에 없어 "명령을 찾을 수 없습니다"가 난다. CLI의 js 파일을
 * 직접 해석해 지금 돌고 있는 node로 실행하면 셸도 PATH도 필요 없다.
 *
 * <p>목업을 끄려면 그냥 `pnpm dev`다 — 그쪽은 지금까지와 똑같이 백엔드(18080)를 본다.
 */
const require = createRequire(import.meta.url);
const nextCli = require.resolve("next/dist/bin/next");

/*
 * 뒤에 붙인 것이 있으면 그대로 넘긴다 — `pnpm dev:mock -p 3002`처럼 포트를 바꿀 수 있다.
 * 3001은 `full` 프로파일의 grafana 자리이므로 피한다(루트 `README.md`의 포트 표).
 *
 * **`--`는 걸러 낸다.** pnpm 11은 `pnpm dev:mock -- -p 3002`의 `--`를 삼키지 않고 인자로 그대로
 * 넘기는데, next는 그것을 프로젝트 디렉터리로 읽고 *"no such directory: .../-p"*로 죽는다.
 */
const extra = process.argv.slice(2).filter((arg) => arg !== "--");
const args = extra.length > 0 ? ["dev", ...extra] : ["dev", "-p", "3000"];

const child = spawn(process.execPath, [nextCli, ...args], {
  stdio: "inherit",
  env: { ...process.env, NEXT_PUBLIC_API_MOCKING: "enabled" },
});

child.on("exit", (code) => process.exit(code ?? 0));
