// 012 랭킹 조회 부하 (Task 0-2)
//
// 008 SC-005 시나리오 4 — "랭킹 조회 초당 200건, p95 100ms 이내"(FR-021).
//
// 무한 스크롤을 흉내 낸다. 첫 페이지만 치면 실제 부하의 일부만 재현된다 —
// RankingService.board()가 "페이지를 넘길 때마다 그 한 벌이 다시 돈다"고 적어 두었으므로
// 페이지를 넘기는 것 자체가 측정 대상이다.
//
// 세션이 필요 없다. dev의 SecurityConfig.PERMIT_ALL_GET에 /api/ranking이 있다(AU-06).
import http from "k6/http";
import { check } from "k6";

export const options = {
  scenarios: {
    ranking: {
      executor: "constant-arrival-rate",
      rate: 200,
      timeUnit: "1s",
      duration: "60s",
      preAllocatedVUs: 50,
      maxVUs: 300,
    },
  },
  // 임계를 넘겨도 계속 돈다 — 개선 전 숫자를 끝까지 받아야 비교가 된다.
  thresholds: {
    http_req_duration: [{ threshold: "p(95)<100", abortOnFail: false }],
    http_req_failed: [{ threshold: "rate<0.01", abortOnFail: false }],
  },
};

const BASE = __ENV.BASE || "http://localhost:18080";
// RankingOrder.DEFAULT_LIMIT = 30. 벤치 사용자 500명이면 약 17페이지다.
const LIMIT = 30;

export default function () {
  const first = http.get(`${BASE}/api/ranking?limit=${LIMIT}`, {
    tags: { page: "first" },
  });
  check(first, { "first page 200": (r) => r.status === 200 });
  if (first.status !== 200) return;

  // 세 번에 한 번은 다음 페이지까지 넘긴다 — 사람이 스크롤하는 모양에 가깝다.
  let cursor = null;
  try {
    cursor = first.json("nextCursor");
  } catch (e) {
    return;
  }
  if (cursor && Math.random() < 0.34) {
    const next = http.get(
      `${BASE}/api/ranking?limit=${LIMIT}&cursor=${encodeURIComponent(cursor)}`,
      { tags: { page: "next" } },
    );
    check(next, { "next page 200": (r) => r.status === 200 });
  }
}
