# `public/flags` — 지구본 국기 이미지

열람 5개국의 영토를 덮는 국기다(005 FR-003). SVG에는 주석을 달기 번거로우므로
출처·라이선스·갱신 방법을 이 파일이 갖는다. `public/geo/README.md`와 같은 자리다.

## 출처

| | |
| --- | --- |
| 원본 | [`flag-icons`](https://github.com/lipis/flag-icons) — `flags/4x3/{kr,us,cn,jp,de}.svg` |
| 라이선스 | MIT |
| 형식 | SVG · `viewBox="0 0 640 480"` (4:3) |
| 크기 | 5개 합쳐 약 3.3KB |

## 왜 `public/`에 커밋하나

`public/geo`와 같은 판단이다. 번들에 넣지 않고 **첫 페인트 이후에** 받는다
(`lib/globe/engine.ts`가 지형이 온 뒤에 `loadGlobeFlags`를 부른다).
npm 의존성으로 두지 않은 이유는 `flag-icons`가 CSS 패키지라 **국기 260장**을 끌고 오는데
여기서 쓰는 것은 다섯 장이기 때문이다.

## ⚠️ `width`·`height`를 지운 채로 두지 않는다

원본에는 `viewBox`만 있고 `width`·`height`가 없다. 그대로 두면 **Firefox에서
`ctx.drawImage`가 아무것도 그리지 않는다** — SVG에 고유 크기가 없으면 래스터화할 크기를
정하지 못한다. Chrome은 그려 주므로 개발 중에는 멀쩡해 보인다.

그래서 받아 올 때 `width="640" height="480"`을 넣는다(아래 명령에 포함되어 있다).

## 국기가 없으면 어떻게 되나

그 나라만 `--color-country-*` 식별색으로 칠해진다(`lib/globe/render.ts`). 404도 디코드 실패도
같다 — 지구본은 계속 돌고 나머지 넷은 국기로 나온다. **조용히 색으로 돌아가므로 눈으로
알아채기 어렵다**, 파일을 지우거나 이름을 바꿨다면 여기를 의심한다.

## 국기를 영토에 얹는 방법

`lib/globe/flags.ts`가 갖는다. 요점만: 국기를 **화면상 상자가 아니라 경위도에 붙인다**.
화면 상자에 맞추면 구체를 돌릴 때마다 무늬 굵기가 출렁이고, 2026-09-15에 이 기능을
되돌린 이유가 정확히 그것이었다.

국기가 덮는 지표 폭은 `flags.ts`의 `FLAG_SPAN_DEG`가 나라별로 갖는다.
**국가를 늘리면 그 표에도 값을 넣는다** — 없으면 12도로 떨어져 큰 나라에 우표만 한 국기가 붙는다.

## 갱신하는 법

```bash
cd frontend
for c in kr us cn jp de; do
  curl -sS "https://raw.githubusercontent.com/lipis/flag-icons/main/flags/4x3/$c.svg" \
    | sed 's|viewBox="0 0 640 480"|width="640" height="480" viewBox="0 0 640 480"|' \
    > "public/flags/$c.svg"
done
grep -c 'width="640" height="480"' public/flags/*.svg   # 전부 1이어야 한다
```

갱신 후 **`viewBox`가 `0 0 640 480` 그대로인지 확인한다.** 원본이 비율을 바꾸면
`sed`가 조용히 아무것도 못 바꾸고, `width` 없는 SVG가 커밋되어 Firefox에서만 국기가 사라진다.
