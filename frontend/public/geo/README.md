# `public/geo` — 지구본 지형 데이터

`countries-110m.json`은 지구본(005 FR-001)이 육지와 국경을 그리는 유일한 원천이다.
JSON에는 주석을 달 수 없으므로 출처·버전·갱신 방법을 이 파일이 갖는다.

## 출처

| | |
| --- | --- |
| 패키지 | [`world-atlas`](https://www.npmjs.com/package/world-atlas) **v2.0.2** (devDependency) |
| 파일 | `node_modules/world-atlas/countries-110m.json` |
| 원 데이터 | [Natural Earth](https://www.naturalearthdata.com/) 1:110m Cultural Vectors, public domain |
| 형식 | TopoJSON (`objects.countries`) — GeoJSON보다 작고 위상을 공유한다 |
| 크기 | 105KB · **feature 177개** |

## 왜 `public/`에 커밋하나

번들에 넣지 않는다. 105KB를 JS 번들에 섞으면 첫 페인트가 그만큼 늦어지는데,
지구본 지형은 **첫 페인트 이후 idle에** 받아도 되는 데이터다
(`lib/globe/geo.ts`가 그렇게 로드한다).

`node_modules`에서 런타임에 읽을 수 없으므로 빌드 산출물에 들어가야 하고,
Next의 `public/`이 그 자리다.

## 열람 국가 5개 — **ISO 3166-1 숫자 코드로 찾는다**

`geometries[].id`가 ISO 3166-1 numeric이다. **이름 문자열(`properties.name`)로 찾지 않는다** —
데이터셋 버전마다 표기가 흔들린다(`South Korea` / `Korea, Rep.` / `Republic of Korea`).

| 코드 | ISO numeric | `properties.name` (v2.0.2) |
| --- | --- | --- |
| `kr` | **410** | South Korea |
| `us` | **840** | United States of America |
| `cn` | **156** | China |
| `jp` | **392** | Japan |
| `de` | **276** | Germany |

> ⚠️ **미국은 본토 조각 하나만 열람 대상으로 쓴다**(2026-09-17 · `lib/globe/geo.ts`의
> `MAINLAND_ONLY`). 이 feature는 `MultiPolygon` 조각이 열 개고 그중 아홉이 하와이와
> 알래스카다. `land`에는 원본이 그대로 들어가므로 두 곳은 일반 육지로 계속 그려진다.

이 5개는 `spec/plan.md §14`의 열람 국가다. 국가가 늘면 여기와 `lib/globe/geo.ts`,
그리고 백엔드 `company/Countries.java`를 함께 고친다.

## 비용 실측 (2026-09-02 · T080)

**배경 지구본이 22개 화면에 깔리므로 이 비용은 전 화면 비용이다**(005 FR-028).

| 항목 | 값 |
| --- | --- |
| `countries-110m.json` 원본 | 107,762 B |
| **nginx gzip 후** | **38,428 B** (64% 압축) |
| 뉴스 페이지 First Load JS | 134 kB (공통 102 kB + 페이지 6.4 kB) |

**번들에 넣지 않은 것이 이 수치의 핵심이다.** 38KB를 JS 번들에 섞으면 First Load JS가
그만큼 늘고 파싱까지 첫 페인트를 막는다. `public/`에 두고 **첫 페인트 이후 idle에** 받으므로
(`lib/globe/geo.ts`) LCP 경로 밖이다 — 지형이 늦게 와도 구체는 이미 돌고 있다.

라이브러리는 `d3-geo`에서 쓰는 것만 가져온다(`geoOrthographic`·`geoPath`·`geoContains`·
`geoDistance`·`geoCentroid`). **`d3` 전체 번들을 넣지 않은 이유**가 이것이다
([research.md R-01](../../../specs/005-news-globe/research.md)).

> ⚠️ 지형 파일이 커지면 **모든 화면**이 느려진다. 50m 해상도(약 4배)로 올리고 싶어지면
> 배경 지구본에는 110m을 쓰고 S1에서만 50m을 받는 식으로 나눠야 한다.

## 갱신하는 법

```bash
cd frontend
pnpm update world-atlas
cp node_modules/world-atlas/countries-110m.json public/geo/countries-110m.json
pnpm test   # geo.test.ts가 feature 수와 5개국 존재를 검사한다
```

갱신 후 **위 표의 ISO 코드 5개가 그대로인지 반드시 확인한다.** 숫자 코드는 안정적이지만
파일 구조(`objects.countries`)가 바뀌면 `geo.ts`의 디코드가 조용히 빈 배열을 돌려준다 —
지구본이 검은 구로만 보이고 에러는 나지 않는다.
