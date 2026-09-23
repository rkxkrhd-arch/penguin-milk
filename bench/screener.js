// 012 종목 조회 부하 (Task 0-2)
//
// 008 FR-021 — "토픽·종목 조회 p95 200ms".
// /api/companies/**는 원래 permitAll이라 세션이 필요 없다.
import http from "k6/http";
import { check } from "k6";

export const options = {
  scenarios: {
    screener: {
      executor: "constant-arrival-rate",
      rate: 100,
      timeUnit: "1s",
      duration: "60s",
      preAllocatedVUs: 30,
      maxVUs: 200,
    },
  },
  thresholds: {
    http_req_duration: [{ threshold: "p(95)<200", abortOnFail: false }],
    http_req_failed: [{ threshold: "rate<0.01", abortOnFail: false }],
  },
};

const BASE = __ENV.BASE || "http://localhost:18080";
// 업종을 돌려 가며 때린다 — 한 업종만 치면 JPA 1차 캐시와 PG 버퍼가 과하게 유리해진다.
const INDUSTRIES = [
  "semiconductor",
  "auto",
  "oil",
  "finance",
  "telecom",
  "renewable",
];

export default function () {
  const industry = INDUSTRIES[Math.floor(Math.random() * INDUSTRIES.length)];
  const res = http.get(
    `${BASE}/api/companies?industry=${industry}&market=KR`,
  );
  check(res, { "status 200": (r) => r.status === 200 });
}
