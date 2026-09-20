import { HttpResponse, http } from "msw";
import type { components, paths } from "@/api/schema";
import { COMPANIES, INDUSTRIES, pick, rand, toCompanyRef } from "../catalog";

/**
 * 뉴스 첫 화면(005) — 지구본·브리핑 패널·좌우 카드가 부르는 경로.
 *
 * <p><b>화면 단위로 넓힌 다음 칸이다</b>(`index.ts`의 그 문단). `shell`이 어느 화면에서나 나가는
 * 넷을 덮고 `replay`가 주차 화면을 덮은 뒤, 목업으로 열 수 없는 화면 중 가장 큰 것이 뉴스였다.
 *
 * <h2>왜 `market.topicsOf`를 쓰지 않나</h2>
 * <p>그쪽은 <b>계약의 다른 스키마</b>다. 주차 토픽(`ReplayWeek.topics`)은 `occurredOn`·
 * `articleCount`·`viewed`를 갖고, 뉴스 카드(`TopicCard`)는 `summaryFirstLine`·`changePct`·
 * `sparkline`·`keywords`를 갖는다. 답하는 물음이 달라 필드가 겹치지 않는다.
 *
 * <p><b>그래서 모양은 새로 만들고 재료는 그대로 쓴다.</b> 종목·업종 목록과 결정적 난수를
 * `catalog`에서 받으므로, 같은 업종이 두 화면에서 다른 종목과 짝지어지는 일이 없다.
 *
 * <h2>값이 새로고침마다 흔들리지 않는다</h2>
 * <p>`catalog`의 `rand(key)`는 <b>키에서 값을 만드는</b> 함수라 같은 키면 언제나 같은 값이다
 * (그 파일의 첫 문단이 이유를 적어 두었다). 이 파일도 날짜를 키에 넣지 않는다 — 넣으면
 * 자정을 넘길 때 화면이 바뀌어, 어제 본 화면과 다른 것이 내 코드 때문인지 매번 의심하게 된다.
 */

type TopicCard = components["schemas"]["TopicCard"];
type Country = components["schemas"]["Country"];
type Industry = components["schemas"]["Industry"];
type CountryCode = components["schemas"]["CountryCode"];
type NewsGlobe = paths["/api/news/globe"]["get"]["responses"]["200"]["content"]["application/json"];
type CountryTopics =
  paths["/api/news/topics"]["get"]["responses"]["200"]["content"]["application/json"];
type NewsHeadlines =
  paths["/api/news/headlines"]["get"]["responses"]["200"]["content"]["application/json"];
type NewsOverlaps =
  paths["/api/news/overlaps"]["get"]["responses"]["200"]["content"]["application/json"];
type NewsCoverage =
  paths["/api/news/coverage"]["get"]["responses"]["200"]["content"]["application/json"];
type TopicReport = paths["/api/topics/{topicId}"]["get"]["responses"]["200"]["content"]["application/json"];

/** 목업이 "오늘"로 쓰는 날짜. 고정값인 이유는 위 문단과 같다. */
const TODAY = "2026-09-18";

/** 백필이 끝나고 볼 것이 있는 날. `prepared: false`로 바꾸면 미생성 안내가 뜬다(009 FR-013). */
const DAY_READY = { prepared: true, topicCount: 13 } as const;

const COUNTRY: Record<CountryCode, Country> = {
  kr: { code: "kr", name: "대한민국", viewOnly: false },
  us: { code: "us", name: "미국", viewOnly: false },
  cn: { code: "cn", name: "중국", viewOnly: false },
  jp: { code: "jp", name: "일본", viewOnly: false },
  de: { code: "de", name: "독일", viewOnly: false },
};

const CODES = Object.keys(COUNTRY) as CountryCode[];

/**
 * 나라마다 토픽 몇 장을 줄지.
 *
 * <p>⚠️ <b>미국이 6장인 것은 의도다.</b> 계약 상한이 업종당 1건, 즉 6장이고(`maxItems: 6`)
 * 브리핑 패널이 <b>넘치는 경우</b>는 그 값에서만 나온다. 패널은 넘칠 때 자기 안에서 스크롤하며
 * 막대는 감추는데(`globals.css`의 `scrollbar-hidden`), 그 모습을 눈으로 확인할 나라가 하나는
 * 있어야 한다.
 *
 * <p>나머지를 적게 둔 것도 의도다 — 안 넘치는 패널과 견줄 수 없으면 "마지막 카드가 경계에서
 * 잘려 보인다"는 신호가 언제 나타나는지 알 수 없다. 독일은 0건이라 빈 상태 문구까지 확인된다.
 */
const TOPIC_COUNT: Record<CountryCode, number> = { us: 6, kr: 4, cn: 2, jp: 1, de: 0 };

/** 업종마다 제목·요약·키워드 한 벌. 내용이 그 업종이어야 업종색과 글이 같은 말을 한다. */
const COPY: Record<Industry, { title: string; summary: string; keywords: string[] }> = {
  semiconductor: {
    title: "미 상무부, 첨단 반도체 장비 수출 통제 범위를 다시 넓히기로 했다",
    summary:
      "통제 품목에 후공정 장비가 새로 들어가면서 장비 업체의 중국 매출 비중이 다시 쟁점이 됐습니다.",
    keywords: ["반도체", "수출규제", "상무부", "후공정", "장비"],
  },
  auto: {
    title: "전기차 보조금 개편안이 국내 완성차의 북미 판매 계획을 흔들고 있다",
    summary: "배터리 원산지 요건이 강화되면 현재 라인업 가운데 절반이 요건을 벗어납니다.",
    keywords: ["전기차", "보조금", "배터리", "원산지", "완성차"],
  },
  oil: {
    title: "OPEC+ 감산 연장 가능성이 커지며 정제마진 전망이 상향 조정됐다",
    summary: "정유사들의 3분기 실적 추정치가 배럴당 1.2달러 올라간 마진을 반영해 조정됐습니다.",
    keywords: ["OPEC", "감산", "정제마진", "유가", "정유"],
  },
  finance: {
    title: "기준금리 동결 이후 은행권 순이자마진 축소가 본격화될 것으로 보인다",
    summary: "예대금리차가 두 달째 좁혀지면서 이자 이익 증가폭이 둔화되고 있습니다.",
    keywords: ["기준금리", "순이자마진", "예대금리차", "은행", "이자이익"],
  },
  telecom: {
    title: "주파수 재할당 대가 산정 방식을 두고 통신 3사와 정부가 맞서고 있다",
    summary: "재할당 대가가 초기안대로 정해지면 내년 설비투자 여력이 줄어든다는 주장입니다.",
    keywords: ["주파수", "재할당", "통신3사", "설비투자", "5G"],
  },
  renewable: {
    title: "해상풍력 고정가격 입찰 상한이 올라가며 사업성 재평가가 이어지고 있다",
    summary: "상한 인상으로 유찰됐던 단지 두 곳이 다시 입찰 대상에 올랐습니다.",
    keywords: ["해상풍력", "고정가격", "입찰", "재생에너지", "단지"],
  },
};

/**
 * 토픽 id는 나라·업종에서 만든다 — `{나라 순번}{업종 순번}`.
 *
 * <p><b>일련번호를 쓰지 않는 이유는 레포트 경로 때문이다.</b> `/api/topics/{id}`는 id 하나만
 * 받는데, 목업이 그 id로 나라와 업종을 되찾을 수 있어야 <b>누른 카드와 열린 레포트가 같은
 * 내용</b>이 된다. 무작위로 지어내면 "카드와 레포트가 다르다"는 진짜 결함을 목업에서 재현할
 * 수 없다 — 목업이 이미 그 상태이기 때문이다.
 */
function topicId(country: CountryCode, industry: Industry): number {
  return (CODES.indexOf(country) + 1) * 100 + (INDUSTRIES.indexOf(industry) + 1);
}

function decodeTopicId(id: number): { country: CountryCode; industry: Industry } | null {
  const country = CODES[Math.floor(id / 100) - 1];
  const industry = INDUSTRIES[(id % 100) - 1];
  return country && industry ? { country, industry } : null;
}

/** 방향과 등락률은 결정적 난수가 정한다. 키에 날짜가 없으므로 값이 흔들리지 않는다. */
function toneOf(country: CountryCode, industry: Industry) {
  const key = `news:${country}:${industry}`;
  const roll = rand(`${key}:dir`);
  const direction = roll < 0.45 ? "up" : roll < 0.8 ? "down" : "mixed";
  const changePct = Number(((rand(`${key}:pct`) * 6 - 2) * (direction === "down" ? -1 : 1)).toFixed(2));
  return {
    direction: direction as components["schemas"]["Direction"],
    impact: (rand(`${key}:imp`) < 0.55 ? "direct" : "indirect") as components["schemas"]["Impact"],
    changePct,
  };
}

/** 5거래일 스파크라인. 방향과 맞춘다 — 오름세 배지에 내림 그래프가 붙으면 거짓말이다. */
function sparkline(changePct: number): number[] {
  return changePct >= 0 ? [98, 99, 101, 100, 103] : [103, 101, 100, 99, 97];
}

function topicCard(country: CountryCode, industry: Industry): TopicCard {
  const copy = COPY[industry];
  const tone = toneOf(country, industry);
  return {
    id: topicId(country, industry),
    industry,
    direction: tone.direction,
    impact: tone.impact,
    title: copy.title,
    fallback: false,
    summaryFirstLine: copy.summary,
    changePct: tone.changePct,
    sparkline: sparkline(tone.changePct),
    keywords: copy.keywords.map((term, i) => ({ id: i + 1, term })),
  };
}

function countryTopics(country: CountryCode): CountryTopics {
  const items = INDUSTRIES.slice(0, TOPIC_COUNT[country]).map((i) => topicCard(country, i));
  return {
    date: TODAY,
    country: COUNTRY[country],
    items,
    dayStatus: { prepared: true, topicCount: items.length },
  };
}

/**
 * 지구본 — 항상 5행이다(계약의 `minItems: 5`).
 *
 * <p><b>업종 분포는 토픽 건수와 맞춘다</b>(005 SC-007). 여기서 지어내면 좌측 카드의 합과
 * 지구본 칩의 합이 달라지고, 그 어긋남은 사용자가 셀 수 있는 자리에서 드러난다.
 */
function newsGlobe(): NewsGlobe {
  return {
    date: TODAY,
    dayStatus: DAY_READY,
    countries: CODES.map((code) => ({ ...COUNTRY[code], topicCount: TOPIC_COUNT[code] })),
    industries: INDUSTRIES.map((industry, i) => ({
      industry,
      count: CODES.filter((c) => TOPIC_COUNT[c] > i).length,
      countries: CODES.filter((c) => TOPIC_COUNT[c] > i),
    })).filter((row) => row.count > 0),
  };
}

/** 헤드라인 — 국가를 넘나들고 기사 수 내림차순이다(005 FR-037). */
function newsHeadlines(limit: number): NewsHeadlines {
  const rows: [CountryCode, Industry, number][] = [
    ["us", "semiconductor", 18],
    ["kr", "auto", 12],
    ["us", "finance", 9],
    ["cn", "oil", 7],
  ];
  return {
    date: TODAY,
    dayStatus: DAY_READY,
    items: rows
      .slice(0, limit)
      .map(([country, industry, articleCount]) => ({
        ...topicCard(country, industry),
        country: COUNTRY[country],
        articleCount,
      })),
  };
}

/** 겹침 — 계약 상한이 3건이다(005 FR-024). 종목은 `catalog`에서 받는다. */
function newsOverlaps(): NewsOverlaps {
  return {
    date: TODAY,
    dayStatus: DAY_READY,
    items: COMPANIES.slice(0, 3).map((company, i) => ({
      company: toCompanyRef(company),
      changePct: Number((rand(`overlap:${company.code}:pct`) * 6 - 2).toFixed(2)),
      volumeRatio: Number((2 + rand(`overlap:${company.code}:vol`) * 2).toFixed(1)),
      topicCount: i + 1,
    })),
  };
}

/**
 * 열람 가능한 날짜 (009 FR-008·FR-014).
 *
 * <p>{@link TODAY}로 끝나는 연속 구간 하나를 준다 — `◀`로 뒤로 갈 수 있어야 과거 날짜 경로도
 * 목업으로 볼 수 있다. <b>주말은 건너뛴다</b>: 거래일이 아니라 토픽이 귀속되지 않으므로
 * (007 FR-004) 그 이틀이 비어 있는 것이 정상이고, 구간은 끊기지 않는다.
 */
function newsCoverage(): NewsCoverage {
  const days: NewsCoverage["days"] = [];
  const end = new Date(`${TODAY}T00:00:00Z`);
  for (let back = 13; back >= 0; back -= 1) {
    const d = new Date(end);
    d.setUTCDate(d.getUTCDate() - back);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    days.push({ date: d.toISOString().slice(0, 10), topicCount: DAY_READY.topicCount });
  }
  // `days`는 달력상 일수가 아니라 **실제로 있는 날 수**다 — 주말을 건너뛰었으므로 둘이 다르다.
  return {
    days,
    ranges: [{ from: days[0].date, to: days[days.length - 1].date, days: days.length }],
  };
}

function topicReport(id: number): TopicReport | null {
  const decoded = decodeTopicId(id);
  if (!decoded) return null;
  const { country, industry } = decoded;
  const copy = COPY[industry];
  const card = topicCard(country, industry);
  const company = pick(`report:${id}:co`, COMPANIES.filter((c) => c.industry === industry));
  return {
    id,
    date: TODAY,
    country: COUNTRY[country],
    industry,
    direction: card.direction,
    impact: card.impact,
    title: copy.title,
    fallback: false,
    // 레포트의 요약은 카드의 한 줄보다 길다 — 전문을 보여 주는 자리다.
    summary: `${copy.summary} 관련 업계는 이번 변화가 분기 실적에 미치는 영향을 두고 서로 다른 전망을 내놓고 있습니다.`,
    keywords: card.keywords,
    articleGroups: [
      {
        country: COUNTRY[country].name,
        toneAvg: 0.3,
        articles: [
          {
            title: copy.title,
            source: "펭귄통신",
            publishedAt: `${TODAY}T09:12:00Z`,
            tone: 0.4,
            url: "https://example.invalid/a",
          },
          {
            title: `${copy.title} — 업계 반응`,
            source: "목업일보",
            publishedAt: `${TODAY}T11:40:00Z`,
            tone: 0.2,
            url: "https://example.invalid/b",
          },
        ],
      },
    ],
    companies: [{ company: toCompanyRef(company), changePct: card.changePct, representative: true }],
  };
}

/** `?limit=`을 읽는다. 없거나 숫자가 아니면 계약의 기본값을 쓴다. */
function limitOf(url: string, fallback: number): number {
  const raw = Number(new URL(url).searchParams.get("limit"));
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

export const newsHandlers = [
  /*
   * 날짜(`?date=`)는 **받되 무시한다.** 어느 날짜를 물어도 같은 값을 주므로 `◀ ▶`로 넘겨도
   * 화면이 달라지지 않는다. 날짜별로 다른 값을 지어내면 무엇이 규칙인지 알 수 없고, 열람
   * 가능한 날짜는 `/api/news/coverage`가 이미 연속 구간으로 준다.
   */
  http.get("/api/news/globe", () => HttpResponse.json(newsGlobe())),

  http.get("/api/news/topics", ({ request }) => {
    const country = new URL(request.url).searchParams.get("country") as CountryCode | null;
    // 계약이 `required: true`로 둔 값이다. 없으면 실제 서버도 400을 준다.
    if (!country || !(country in COUNTRY)) {
      return HttpResponse.json(
        { code: "VALIDATION", message: "country가 필요합니다", retryable: false, requestId: "mock" },
        { status: 400 },
      );
    }
    return HttpResponse.json(countryTopics(country));
  }),

  http.get("/api/news/headlines", ({ request }) =>
    HttpResponse.json(newsHeadlines(limitOf(request.url, 3))),
  ),
  http.get("/api/news/overlaps", () => HttpResponse.json(newsOverlaps())),
  http.get("/api/news/coverage", () => HttpResponse.json(newsCoverage())),

  /** 급증 키워드는 006 소유지만 뉴스 화면이 카드로 쓴다(005 FR-025). **껍데기 없는 배열이다.** */
  http.get("/api/keywords/trending", ({ request }) => {
    const terms = ["수출규제", "보조금", "정제마진", "예대금리차", "해상풍력", "재할당"];
    return HttpResponse.json(
      terms.slice(0, limitOf(request.url, 5)).map((term, i) => ({ id: i + 1, term })),
    );
  }),

  http.get("/api/topics/:topicId", ({ params }) => {
    const report = topicReport(Number(params.topicId));
    return report
      ? HttpResponse.json(report)
      : HttpResponse.json(
          { code: "NOT_FOUND", message: "토픽을 찾을 수 없습니다", retryable: false, requestId: "mock" },
          { status: 404 },
        );
  }),
];
