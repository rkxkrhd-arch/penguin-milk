"use client";

import { useEffect, useRef } from "react";
import type { OGLRenderingContext } from "ogl";
import { channels } from "@/lib/globe/palette";
import { prefersReducedMotion } from "./motion";
import { usePaintGates } from "./paintGates";

/**
 * 첫 칸의 밤하늘과 그 위를 흐르는 오로라 (010 FR-003a·FR-014 · `screens.md §2-8`).
 *
 * <p>셰이더는 <b>React Bits `Backgrounds/Aurora`</b>(MIT + Commons Clause,
 * © 2026 David Haz — https://reactbits.dev/backgrounds/aurora)의 것을 그대로 옮겼다.
 * 고친 것은 <b>감싸는 쪽</b>뿐이다 — 색을 토큰에서 읽고, 화면 밖에서는 멈추고, 동작 줄이기에서는
 * 한 장만 그린다. 셰이더 본문을 손대면 원본과 대조할 수 없게 되므로 <b>수식은 건드리지 않는다.</b>
 *
 * <h2>왜 밤하늘이 함께 있나</h2>
 * <p><b>이 셰이더는 어두운 바닥을 전제로 만들어졌다.</b> <code>intensity × rampColor</code>를
 * 얹는 방식이라 흰 바닥에서는 색이 그대로 <b>어두운 띠</b>가 된다. 그래서 2026-09-09 낮까지는
 * 밝은 쪽으로 섞는 `lightMode`로 물러서 있었는데, <b>그러면 라임과 보라가 파스텔로 주저앉는다</b>
 * (오너: *"배경이 흰색 계열이라 오로라가 잘 보이지가 않아"*).
 *
 * <p>위쪽 한 뼘만 밤으로 만들면 그 물러섬이 필요 없어진다. 그래서 이 컴포넌트는 두 겹이다 —
 * <b>CSS 그라디언트로 된 밤하늘</b>(`aurora-night`)과 그 위의 캔버스. 밤하늘은 WebGL이 없어도
 * 남는다.
 *
 * <h2>⚠️ 어둠이 글자에 닿으면 안 된다 — 그런데 둘의 한계가 다르다</h2>
 * <p><b>랜딩은 라이트 테마 전용이고</b>(010 spec §비목표) 이 칸의 글자는 표면 없이 놓인
 * `text-ink`다(FR-014). 그러니 어둠이 글자 자리까지 내려오면 글자가 읽히지 않는다. 그런데
 * <b>밤하늘과 오로라는 허용치가 다르고, 그것이 이 컴포넌트의 구조를 정했다.</b>
 *
 * <p><b>밤하늘은 옅어지기만 하면 된다.</b> `void` 위에 검정을 알파로 얹는 것이므로 글자
 * 자리에서 <b>41%까지는 4.5:1을 넘는다</b>(41%에서 4.66:1, 45%에서 4.12:1). 그래서 밤은
 * 글자 위에서 끝날 필요가 없고 <b>꼬리를 길게 끌 수 있다</b> — 그 길이가 "점점 밝아지는"
 * 느낌을 만든다.
 *
 * <p><b>오로라는 완전히 끝나야 한다.</b> 원본 모드에서 띠의 아랫단은 투명해지는 것이 아니라
 * <b>어두워진다</b>(<code>intensity → 0</code>). 검은 하늘 위에서는 하늘에 녹지만 밝은 바닥에서는
 * <b>짙은 보라 띠</b>로 남는다. 그래서 오로라 상자는 밤하늘 상자의 <b>56%</b>뿐이다.
 *
 * <p><b>실제로 재서 갈랐다.</b> 두 상자를 같은 높이로 두었을 때와 나눴을 때, 글자가 앉는
 * 배경의 최악값이다(sRGB 렌더 · 별과 글자를 걷어내고 잰 값):
 *
 * <pre>
 *   브랜드 줄이 시작하는 자리   1440×900 → 34.9%   1440×640 → 24.4%(가장 불리)
 *
 *   오로라를 밤하늘과 같은 높이로   900: 8.02:1    640: 1.37:1  ← 미달
 *   오로라를 밤하늘의 56%로         900: 8.89:1    640: 6.14:1  ← 이 판
 * </pre>
 *
 * <p><b>1.37:1이 그 보라 띠다.</b> 640px에서 덩어리가 위로 올라오면서 브랜드 줄이 정확히 그
 * 자리에 들어갔다. <b>가장 짧은 화면이 이 값을 정한다</b> — 넓고 높은 화면만 보면 통과한다.</p>
 *
 * <h2>색은 토큰에서 읽는다</h2>
 * <p>`--color-aurora-1·2·3` 셋이다(2026-09-09 오너 지정 · AGENTS.md §1). 라임 → 연보라 →
 * 보라가 왼쪽에서 오른쪽으로 놓인다. ⚠️ <b>이 셋은 의미색·국가색과 다른 축이고 섞지
 * 않는다</b> — 특히 `aurora-1`의 라임을 `neon-emerald`(호재) 자리에 쓰면 거짓말이 된다.
 *
 * <p><b>세기를 깎지 않는다.</b> 밝은 바닥 위에 있던 동안은 글자의 대비 때문에 층을 55%까지
 * 눌러야 했고(70%에서 4.01:1로 미달), 그 눌림이 색을 흐리게 했다. 밤하늘 위로 옮기면서 층
 * 아래에 글자가 없어졌으므로 그 제약도 함께 사라졌다.
 *
 * <p>⚠️ <b>대비를 잴 때 별을 배경으로 세지 않는다.</b> 이 화면에는 1px 별이 뿌려져 있어서
 * (`starfield.ts`) 픽셀을 그냥 훑으면 <b>별 한 점이 최악값으로 잡힌다</b> — 실제로 그것 때문에
 * 세기를 한 번 잘못 내렸다. 별은 배경 위에 찍힌 점이지 글자가 앉는 배경이 아니다.
 *
 * <h2>도는 동안 지불하는 것</h2>
 * <p><b>첫 칸을 벗어나면 멈춘다.</b> 랜딩은 여섯 칸이고 지구본 엔진이 이미 rAF 루프를 돌린다 —
 * 나머지 다섯 칸을 지나는 동안 보이지도 않는 WebGL 루프가 함께 도는 것은 그냥 낭비다.
 * 탭이 뒤로 가도 마찬가지다.
 *
 * <p><b>`ogl`은 이 컴포넌트가 화면에 붙은 뒤에 받아 온다.</b> 정적 `import`로 두면 랜딩의 첫
 * 번들에 들어가 첫 그림을 그리기 전에 내려받아야 한다 — 배경 장식이 본문보다 먼저 올 이유가 없다.
 *
 * <p><b>WebGL2가 없으면 밤하늘만 남는다.</b> 캔버스 상자가 `opacity-0`으로 남을 뿐이고,
 * 위에서 아래로 밝아지는 배경은 CSS라 그대로 있다 — 오로라는 없어도 되는 층이므로 폴백을
 * 그리지 않는다(jsdom도 이 길로 간다).
 */

/**
 * 색 정지점 셋이 읽는 토큰. 값은 `globals.css`의 `@theme`이 갖는다(AGENTS.md §1).
 *
 * <p><b>왼쪽에서 오른쪽 순서다.</b> 셰이더가 화면 가로(`uv.x`)를 0·0.5·1 세 자리로 나눠
 * 섞으므로 순서를 바꾸면 색이 놓이는 자리가 바뀐다.
 */
const STOP_TOKENS = ["--color-aurora-1", "--color-aurora-2", "--color-aurora-3"] as const;

/**
 * 원본 셰이더 — React Bits `Backgrounds/Aurora` (MIT + Commons Clause, © 2026 David Haz).
 * **수식을 고치지 않는다.** 고쳐야 할 것이 생기면 감싸는 쪽에서 uniform으로 넘긴다.
 */
const VERT = /* glsl */ `#version 300 es
in vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

const FRAG = /* glsl */ `#version 300 es
precision highp float;

uniform float uTime;
uniform float uAmplitude;
uniform vec3 uColorStops[3];
uniform vec2 uResolution;
uniform float uBlend;
uniform float uLightMode;

out vec4 fragColor;

vec3 permute(vec3 x) {
  return mod(((x * 34.0) + 1.0) * x, 289.0);
}

float snoise(vec2 v){
  const vec4 C = vec4(
      0.211324865405187, 0.366025403784439,
      -0.577350269189626, 0.024390243902439
  );
  vec2 i  = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);

  vec3 p = permute(
      permute(i.y + vec3(0.0, i1.y, 1.0))
    + i.x + vec3(0.0, i1.x, 1.0)
  );

  vec3 m = max(
      0.5 - vec3(
          dot(x0, x0),
          dot(x12.xy, x12.xy),
          dot(x12.zw, x12.zw)
      ),
      0.0
  );
  m = m * m;
  m = m * m;

  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0*a0 + h*h);

  vec3 g;
  g.x  = a0.x  * x0.x  + h.x  * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

struct ColorStop {
  vec3 color;
  float position;
};

#define COLOR_RAMP(colors, factor, finalColor) {              \
  int index = 0;                                            \
  for (int i = 0; i < 2; i++) {                               \
     ColorStop currentColor = colors[i];                    \
     bool isInBetween = currentColor.position <= factor;    \
     index = int(mix(float(index), float(i), float(isInBetween))); \
  }                                                         \
  ColorStop currentColor = colors[index];                   \
  ColorStop nextColor = colors[index + 1];                  \
  float range = nextColor.position - currentColor.position; \
  float lerpFactor = (factor - currentColor.position) / range; \
  finalColor = mix(currentColor.color, nextColor.color, lerpFactor); \
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;

  ColorStop colors[3];
  colors[0] = ColorStop(uColorStops[0], 0.0);
  colors[1] = ColorStop(uColorStops[1], 0.5);
  colors[2] = ColorStop(uColorStops[2], 1.0);

  vec3 rampColor;
  COLOR_RAMP(colors, uv.x, rampColor);

  float height = snoise(vec2(uv.x * 2.0 + uTime * 0.1, uTime * 0.25)) * 0.5 * uAmplitude;
  height = exp(height);
  height = (uv.y * 2.0 - height + 0.2);
  float intensity = 0.6 * height;

  float midPoint = 0.20;
  float auroraAlpha = smoothstep(midPoint - uBlend * 0.5, midPoint + uBlend * 0.5, intensity);

  vec3 auroraColor = intensity * rampColor;

  if (uLightMode > 0.5) {
    float energy = clamp(max(intensity, 0.0), 0.0, 1.0);
    float coverage = clamp(auroraAlpha * (0.55 + 0.45 * energy), 0.0, 0.86);
    vec3 chroma = pow(clamp(rampColor, 0.0, 1.0), vec3(1.2));
    float chromaPeak = max(chroma.r, max(chroma.g, chroma.b));
    chroma /= max(chromaPeak, 0.0001);
    fragColor = vec4(mix(vec3(1.0), chroma, min(coverage * 1.08, 0.94)), 1.0);
  } else {
    fragColor = vec4(auroraColor * auroraAlpha, auroraAlpha);
  }
}
`;

/**
 * 흐르는 속도. 배경 지구본이 90초에 한 바퀴인 화면이라(`animate-slow-spin`) 오로라가 그보다
 * 눈에 띄게 움직이면 시선이 배경에 붙는다. 원본 기본값(1.0)의 절반이다.
 */
const SPEED = 0.5;

/**
 * 띠의 굽이. 원본 기본값(1.0)보다 크게 둔다 — 1440px 폭에서는 잡음의 파장이 화면보다 길어
 * 아래 가장자리가 거의 직선으로 보였다. 오로라로 읽히게 하는 것이 이 값이다.
 */
const AMPLITUDE = 1.3;

/**
 * 띠 가장자리의 무름. 원본 기본값(0.5)보다 조금 조인다 — 더 무르게 하면 굽이가 함께 뭉개져
 * 그냥 위쪽이 파란 그라디언트가 된다. 조이는 방향의 한계는 그 반대다(경계가 선처럼 읽힌다).
 */
const BLEND = 0.45;

export function HeroAurora() {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    /*
     * **가림막에 "더 그릴 것이 없다"를 알린다**(010 FR-020 · `paintGates.ts`). 첫 프레임을
     * 그렸을 때만이 아니라 **그릴 수 없음을 알았을 때도** 부른다 — 그러지 않으면 WebGL2가
     * 없는 환경에서 가림막이 오지 않을 오로라를 6초 동안 기다린다.
     */
    const painted = () => usePaintGates.getState().markPainted("aurora");
    /*
     * **여기서 jsdom이 걸러진다.** 캔버스로 컨텍스트를 만들어 보는 검사가 더 정확하지만,
     * jsdom은 `getContext()`를 부르는 것만으로 "Not implemented"를 콘솔에 쏟는다 — 랜딩
     * 테스트 한 파일에서 서른 줄이었다. 생성자 자체가 없는지를 먼저 본다.
     */
    if (!host || typeof WebGL2RenderingContext === "undefined") {
      painted();
      return;
    }

    /*
     * 비동기로 받아 오는 사이에 컴포넌트가 사라질 수 있다. `disposed`가 그때를 잡고,
     * `stop`은 이미 시작한 루프를 세운다 — 둘 중 어느 쪽이 먼저일지는 정해져 있지 않다.
     *
     * ⚠️ **사라진 뒤에는 알리지 않는다.** 개발 모드의 Strict Mode가 effect를 두 번 돌리는데,
     * 첫 번째 실행의 프로미스가 풀리며 알려 버리면 두 번째 실행이 아직 그리기 전에 가림막이
     * 걷힌다. 알리는 것은 **살아 있는 실행**의 몫이다.
     */
    let disposed = false;
    let stop: (() => void) | null = null;

    void import("ogl").then(
      ({ Renderer, Program, Mesh, Triangle }) => {
        if (disposed) return;
        /*
         * **컨텍스트 생성은 실패할 수 있다.** GPU가 차단 목록에 있거나 살아 있는 컨텍스트가
         * 이미 상한이면 브라우저가 내주지 않는다. 배경 장식 하나 때문에 첫 화면이 통째로
         * 죽는 것이 최악이므로, 실패하면 오로라만 없는 상태로 남는다.
         */
        try {
          stop = start(host, { Renderer, Program, Mesh, Triangle });
        } catch {
          stop = null;
        }
        /*
         * `start`가 돌아왔으면 첫 프레임은 이미 그려져 있다(`resize()`가 한 장 그린다).
         * WebGL1로 물러나 `null`이 왔거나 위에서 실패했어도 마찬가지로 알린다 — 그 환경에서
         * 오로라는 더 오지 않는다.
         */
        painted();
      },
      () => {
        // 청크가 오지 않으면(배포 직후 404·확장의 차단) 오로라만 없다. 가림막이 기다릴 것도 없다.
        if (!disposed) painted();
      },
    );

    return () => {
      disposed = true;
      stop?.();
    };
  }, []);

  return (
    /*
      **배경 층이다**(`screens.md §3`의 z 표 — 배경 0). 클릭도 낭독도 가져가지 않는다.

      **밤하늘은 이 컴포넌트가 갖지 않는다.** 그것은 칸 전체의 배경이고(`LandingHero`의
      `hero-night`), 여기는 그 하늘 위 한 뼘이다. 한때 둘을 한 컴포넌트에 두었는데, 밤이 칸
      전체로 커지면서 **"오로라가 없으면 하늘도 없다"가 되어 버리는** 구조였다.

      ⚠️ **높이 26%가 이 컴포넌트에서 가장 미묘한 값이다.** 원본 모드에서 띠의 위쪽은 밝고
      아래쪽은 어두워지는데(<code>intensity → 0</code>), **밝은 쪽이 글자 뒤로 오면 흰 글자가
      라임 위에 앉아 2.5:1이 된다.** 가운데 덩어리는 높이 290px 고정에 세로 가운데 정렬이라
      칸이 짧을수록 위로 올라오고, 가장 짧은 화면(640px)에서 **24.4%**에서 시작한다. 마스크가
      완전히 지우는 85%는 칸으로 **22.1%**이므로 2.3%가 남는다.

      ⚠️ **지우기 시작하는 자리(62%)는 띠의 아래 가장자리(상자의 57% 언저리)보다 아래여야
      한다** — 위에서 지우면 굽이가 먹혀 그냥 색 그라디언트가 된다. 그래서 **여유가 모자라면
      마스크가 아니라 상자를 줄인다.** 두 값은 붙어 있다.

      **세기를 깎지 않는다**(`opacity-100`). 밝은 바닥 위에 있던 판에서는 글자의 대비 때문에
      55%까지 눌러야 했지만, 밤 위에는 그럴 이유가 없다.

      **준비되기 전에는 없다.** WebGL이 없는 환경에서는 `data-ready`가 붙지 않아 이 상자가
      영영 투명하다 — 폴백 그림을 두지 않는 것이 의도다. 밤하늘은 CSS라 그대로 남는다.
    */
    <div
      ref={hostRef}
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[46%] opacity-0 [mask-image:linear-gradient(to_bottom,black_0%,black_62%,transparent_85%)] motion-safe:transition-opacity motion-safe:duration-700 data-[ready=true]:opacity-100"
    />
  );
}

/** 토큰 셋을 셰이더가 받는 0~1 삼원색으로 읽는다. */
function readStops(): [number, number, number][] {
  const style = getComputedStyle(document.documentElement);
  return STOP_TOKENS.map((token) => {
    const [r, g, b] = channels(style.getPropertyValue(token));
    return [r / 255, g / 255, b / 255] as [number, number, number];
  });
}

type Ogl = Pick<typeof import("ogl"), "Renderer" | "Program" | "Mesh" | "Triangle">;

/**
 * 캔버스를 붙이고 루프를 돌린다. 돌려주는 함수가 그 전부를 되돌린다.
 *
 * <p><b>React 상태를 쓰지 않는다.</b> 지구본 엔진과 같은 이유다 — rAF가 60fps로 도는데
 * `setState`를 걸면 초당 60번 리렌더다(`lib/globe/engine.ts`).
 */
function start(host: HTMLDivElement, { Renderer, Program, Mesh, Triangle }: Ogl): (() => void) | null {
  /*
   * `dpr`을 올리지 않는다(기본 1). 그리는 것이 부드러운 그라디언트뿐이라 계단이 보일 가장자리가
   * 없는데, 2로 올리면 픽셀 수가 넉 배가 된다.
   */
  const renderer = new Renderer({ alpha: true, premultipliedAlpha: true, antialias: true });
  const gl = renderer.gl;

  /*
   * **WebGL1로 물러나면 그리지 않는다.** `ogl`은 2를 못 받으면 조용히 1로 내려가는데,
   * 이 셰이더는 `#version 300 es`라 그때 컴파일이 깨진다. 깨진 화면보다 없는 편이 낫다.
   */
  if (!renderer.isWebgl2) {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return null;
  }
  gl.clearColor(0, 0, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.canvas.style.backgroundColor = "transparent";
  // 캔버스는 인라인 요소라 아래에 글꼴 여백이 생긴다.
  gl.canvas.style.display = "block";

  const geometry = new Triangle(gl);
  // 화면을 덮는 삼각형 하나뿐이라 uv 속성을 쓰지 않는다 — 원본과 같다.
  if (geometry.attributes.uv) delete geometry.attributes.uv;

  const program = new Program(gl, {
    vertex: VERT,
    fragment: FRAG,
    uniforms: {
      uTime: { value: 0 },
      uAmplitude: { value: AMPLITUDE },
      uColorStops: { value: readStops() },
      uResolution: { value: [host.offsetWidth, host.offsetHeight] },
      uBlend: { value: BLEND },
      /*
       * **원본 모드다**(0). 밝은 쪽으로 섞는 `lightMode`는 흰 바닥을 위한 물러섬이었고,
       * 밤하늘이 생긴 지금은 원본이 의도한 대로 어둠 위에 빛을 더한다.
       */
      uLightMode: { value: 0 },
    },
  });

  const mesh = new Mesh(gl, { geometry, program });
  host.appendChild(gl.canvas);

  const draw = () => renderer.render({ scene: mesh });

  const resize = () => {
    const width = host.offsetWidth;
    const height = host.offsetHeight;
    if (width === 0 || height === 0) return;
    renderer.setSize(width, height);
    program.uniforms.uResolution.value = [width, height];
    // 멈춰 있는 동안 크기가 바뀌면 늘어난 그림이 남는다 — 한 장 다시 그린다.
    draw();
  };

  /*
   * **`window`의 `resize`가 아니라 이 상자를 관찰한다.** 높이가 칸의 백분율이라 모바일
   * 브라우저의 주소창이 접히는 것만으로도 바뀌는데, 그때 `resize` 이벤트는 오지 않는다.
   */
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  host.setAttribute("data-ready", "true");

  /*
   * **동작 줄이기에서는 한 장으로 끝난다**(010 FR-007 · `motion.ts`). 오로라는 읽을 내용이
   * 아니라 배경이므로 멈춘 그림으로 남기는 것이 옳고, 그때 rAF 루프는 아예 시작하지 않는다.
   */
  if (prefersReducedMotion()) {
    return () => {
      observer.disconnect();
      teardown(gl, host);
    };
  }

  /** 첫 칸에 있는가. 나머지 다섯 칸을 지나는 동안 보이지 않는 루프를 돌리지 않는다. */
  let onScreen = true;
  const watcher = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) onScreen = entry.isIntersecting;
    },
    { threshold: 0 },
  );
  watcher.observe(host);

  /*
   * **흐른 시간을 직접 센다.** rAF가 주는 `t`를 그대로 쓰면 멈췄다 돌아올 때 그 사이에 흐른
   * 만큼 오로라가 건너뛴다 — 첫 칸으로 되돌아온 사람에게 배경이 한 번 튀어 보인다.
   */
  let last = 0;
  let elapsed = 0;
  let raf = 0;

  const frame = (t: number) => {
    raf = requestAnimationFrame(frame);

    const delta = last === 0 ? 0 : t - last;
    last = t;

    if (!onScreen || document.hidden) return;

    elapsed += delta;
    program.uniforms.uTime.value = elapsed * 0.001 * SPEED;
    draw();
  };
  raf = requestAnimationFrame(frame);

  return () => {
    cancelAnimationFrame(raf);
    watcher.disconnect();
    observer.disconnect();
    teardown(gl, host);
  };
}

/**
 * 컨텍스트를 놓아 준다.
 *
 * <p><b>캔버스를 지우는 것만으로는 부족하다.</b> 브라우저마다 동시에 살 수 있는 WebGL
 * 컨텍스트 수가 정해져 있어서, 랜딩을 여러 번 드나들면 가장 오래된 것부터 강제로 잃는다.
 */
function teardown(gl: OGLRenderingContext, host: HTMLDivElement): void {
  host.removeAttribute("data-ready");
  if (gl.canvas.parentNode === host) host.removeChild(gl.canvas);
  gl.getExtension("WEBGL_lose_context")?.loseContext();
}
