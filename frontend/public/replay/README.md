# `public/replay` — 시나리오 카드 사진

과거 모의투자(009)의 시나리오 선택 화면(S42)에서 **카드 배경으로 깔리는 사진**이다.
`components/replay/ScenarioList.tsx`의 `ScenarioCard`가 쓰고, 어느 프리셋에 어느 사진이
붙는지는 `components/replay/scenarioImage.ts`가 정한다.

`public/flags`·`public/geo`와 같은 자리다 — 이미지에는 주석을 달 수 없으므로 출처·크기·
갱신 방법을 이 파일이 갖는다.

## 무엇이 있나

| 파일 | 사건 | 구간 |
| --- | --- | --- |
| `covid-{1x,2x}.webp` | 코로나19 대유행 | 2020년 상반기 |
| `ukraine-{1x,2x}.webp` | 러시아·우크라이나 전쟁 | 2022년 상반기 |
| `svb-{1x,2x}.webp` | 실리콘밸리은행 파산 | 2023년 상반기 |

## 출처와 라이선스

| | |
| --- | --- |
| 원본 | **오너가 2026-09-22에 건넨 JPEG 3장**(1536×1024). 편집 없이 크기만 줄였다 |
| 라이선스 | ⚠️ **확인 전이다.** 배포 전에 오너가 출처와 사용 범위를 확인해야 한다 |

⚠️ 세 장 모두 **주식 시황을 합성한 그림**이고 숫자와 지수 이름이 그림 안에 찍혀 있다.
그 숫자는 우리 데이터가 아니다 — 카드는 사진 위에 스크림을 깔고 그 위에 우리 글자를 얹는다.

## 크기

| | 폭 | 용량 |
| --- | --- | --- |
| 1x | 440px | 17~23KB |
| 2x | 880px | 45~64KB |

카드는 3열(약 277px)·2열(약 440px)·1열로 서므로 1x가 가장 넓은 칸을 덮고 2x가 고밀도
화면을 덮는다. `<img srcSet>`으로 둘을 함께 주고 **`next/image`를 쓰지 않는다** —
`frontend/AGENTS.md` §0의 판단이고 `components/landing/LandingLoader.tsx`가 같은 이유로
손으로 줄인 WebP를 쓴다.

## 다시 만들 때

원본 JPEG에서 다음과 같이 줄였다. `sharp`는 Next가 끌고 오는 것이라 따로 설치하지 않는다.

```js
// frontend/에서 node로 실행한다
const sharp = require("./node_modules/.pnpm/sharp@0.35.4_@types+node@22.20.1/node_modules/sharp");
await sharp(원본).resize({ width: 440 }).webp({ quality: 72 }).toFile("public/replay/<이름>-1x.webp");
await sharp(원본).resize({ width: 880 }).webp({ quality: 66 }).toFile("public/replay/<이름>-2x.webp");
```

## 시나리오를 더할 때

사진만 넣으면 화면에 붙지 않는다. `components/replay/scenarioImage.ts`의 `EVENTS`에
**제목의 말과 사건 구간**을 함께 적어야 그 프리셋이 사진을 찾는다. 계약
(`/api/replay/presets`)에 사진을 가리키는 필드가 없어서 그 판정을 화면이 갖는다.

사진이 없는 프리셋은 **사진 없이** 글자 카드로 선다. 모르는 사건에 아무 사진이나 세우면
카드가 거짓말을 한다.
