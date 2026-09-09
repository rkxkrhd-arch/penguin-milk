import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Suspense } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const routes = vi.hoisted(() => ({ map: new Map<string, unknown>(), called: [] as string[] }));
vi.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {},
  AUTH_REQUIRED_EVENT: "auth:required",
  api: {
    get: async (path: string) => {
      routes.called.push(path);
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      return routes.map.get(path);
    },
  },
}));

import type { TopicReport } from "@/api/news";
import TopicReportPage from "@/app/topics/[topicId]/page";
import { SUMMARY_PENDING_LABEL, SUMMARY_PENDING_MESSAGE } from "@/components/shell/SummaryPending";

function report(over: Partial<TopicReport> = {}): TopicReport {
  return {
    id: 7,
    date: "2026-09-09",
    country: { code: "kr", name: "대한민국", viewOnly: false },
    industry: "auto",
    direction: "mixed",
    impact: "direct",
    title: "기아 3분기 실적, 시장 기대치 상회",
    fallback: false,
    summary: "영업이익이 컨센서스를 웃돌았다.",
    keywords: [{ id: 1, term: "기아" }],
    articleGroups: [],
    companies: [],
    ...over,
  };
}

/**
 * 앱 라우터가 넘기는 `params`는 Promise고 페이지가 `use(params)`로 읽는다. 테스트에서
 * 날것의 `Promise.resolve()`를 넘기면 jsdom에서 서스펜드가 풀리지 않아 폴백만 남는다(실측 —
 * `findBy*`가 `act`로 감싸 기다려도 같았다). React가 `status: "fulfilled"` + `value`가 붙은
 * thenable은 **서스펜드 없이 동기로 읽으므로** 그 모양으로 만들어 넘긴다.
 *
 * ⚠️ 이것은 React 내부 규약(tracked thenable)에 기대는 우회다(코드리뷰 2026-09-09). 이 파일이
 * 검증하는 것은 **`fallback`에 따른 표시 분기**뿐이고, `params`의 서스펜드·해제 동작은
 * 검증하지 않는다. React가 규약을 바꾸면 제품 코드와 무관하게 이 헬퍼가 깨진다 — 그때는 이
 * 헬퍼 하나만 고친다.
 */
function settledParams(topicId: string) {
  const value = { topicId };
  return Object.assign(Promise.resolve(value), { status: "fulfilled" as const, value });
}

function renderPage() {
  // 쿼리 캐시는 테스트마다 새로 만든다 — 공유하면 앞 테스트의 응답이 샌다(AGENTS.md §9)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Suspense fallback={null}>
        <TopicReportPage params={settledParams("7")} />
      </Suspense>
    </QueryClientProvider>,
  );
}

/**
 * S15P21E103-184 — 관측된 토픽(`타이거즈 · 대구 · 라이온즈`, 요약 없음)이 고장처럼 보였다.
 *
 * T059는 폴백이면 요약 자리를 통째로 비웠다. 그 결과 단어 나열 제목과 빈 자리가 함께 남아
 * 이슈를 등록한 사람도 파이프라인 결함으로 오해했다. 이제 상태를 말한다.
 */
describe("토픽 레포트 — 요약 준비 중", () => {
  beforeEach(() => {
    routes.map.clear();
    routes.called.length = 0;
  });

  it("폴백이면 배지와 한 문장을 그린다 — 제목은 키워드 나열 그대로", async () => {
    routes.map.set(
      "/api/topics/7",
      report({ title: "타이거즈 · 대구 · 라이온즈", fallback: true, summary: null }),
    );
    renderPage();

    expect(await screen.findByRole("heading", { level: 1, name: "타이거즈 · 대구 · 라이온즈" }))
      .toBeInTheDocument();
    expect(screen.getByText(SUMMARY_PENDING_LABEL)).toBeInTheDocument();
    expect(screen.getByText(SUMMARY_PENDING_MESSAGE)).toBeInTheDocument();
  });

  it("정식 제목이면 요약을 그리고 준비 중 표시는 없다", async () => {
    routes.map.set("/api/topics/7", report());
    renderPage();

    expect(await screen.findByText("영업이익이 컨센서스를 웃돌았다.")).toBeInTheDocument();
    expect(screen.queryByText(SUMMARY_PENDING_LABEL)).toBeNull();
    expect(screen.queryByText(SUMMARY_PENDING_MESSAGE)).toBeNull();
  });
});
