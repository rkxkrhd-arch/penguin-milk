/*
 * ⚠ eslint-config-next는 프레임워크(next 15)보다 메이저가 하나 앞선 16에 **의도적으로** 고정돼 있다.
 *   16이 끌고 오는 eslint-plugin-react-hooks@7이 `set-state-in-effect` 같은 규칙을 켜 주는데,
 *   이게 실제로 버그를 잡았다 — 헤더의 returnTo(useSyncExternalStore로 교체)와
 *   003 주문 패널의 useEffect 폴링(useQuery로 교체) 둘 다 이 규칙이 찾아냈다.
 *
 *   15로 내리면 이 규칙이 사라지고, 게다가 15는 flat config를 내보내지 않아 FlatCompat이 필요하다.
 *   범위를 `^16`으로 열어 두면 새 규칙이 조용히 추가돼 남의 기존 코드에서 CI가 깨진다
 *   (2026-09-01 dev #25가 정확히 그렇게 죽었다). 올릴 때는 의도적으로, 전체 lint를 돌려 보고 올린다.
 */
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

// ⚠ eslint는 9에 고정되어 있다(package.json). 10으로 올리면 eslint-config-next가 끌고 오는
// eslint-plugin-react@7.37이 제거된 context.getFilename()을 불러 전체 lint가 죽는다.
// Next 쪽이 ESLint 10을 지원하면 그때 같이 올릴 것.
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

  /*
   * AGENTS.md의 규칙 중 **기계가 잡을 수 있는 것**은 여기로 옮긴다.
   * 문서에만 있는 규칙은 반년이면 아무도 안 지킨다 — 리뷰어가 매번 기억해야 하기 때문이다.
   */
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "swr",
              message:
                "서버 상태는 TanStack Query 하나가 소유한다. 캐시가 둘로 갈리면 헤더와 지갑 화면의 총자산이 어긋난다(NF-01). — AGENTS.md §0",
            },
            {
              name: "axios",
              message:
                "HTTP는 @/api/client의 api.get/post/delete를 쓴다. 쿠키·CSRF·401 처리가 거기 모여 있다. — AGENTS.md §0",
            },
          ],
          patterns: [
            {
              group: ["**/api/schema.d", "**/api/schema.d.*"],
              message: "생성물이다. `@/api/schema`에서 paths·components 타입만 가져온다. — AGENTS.md §0",
            },
          ],
        },
      ],
    },
  },

  {
    // 훅 안에서는 fetch를 직접 써야 할 수도 있으므로 컴포넌트에만 건다.
    files: ["src/app/**/*.tsx", "src/components/**/*.tsx"],
    rules: {
      "no-restricted-globals": [
        "error",
        {
          name: "fetch",
          message:
            "화면은 직접 fetch하지 않는다. src/lib의 훅을 쓰거나 새로 만든다. — AGENTS.md §4",
        },
      ],
    },
  },
];

export default config;
