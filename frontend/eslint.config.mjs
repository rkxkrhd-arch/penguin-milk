import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

// eslint-config-next 15.5는 이미 flat config 배열을 내보낸다 — FlatCompat으로 감싸면
// ESLint 10에서 "Converting circular structure to JSON"으로 죽는다. 그냥 펼친다.
const config = [
  {
    ignores: [
      ".next/**",
      "next-env.d.ts",
      "src/api/schema.d.ts", // openapi-typescript 생성물. 손대지 않는다.
    ],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
];

export default config;
