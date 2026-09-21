"use client";

import { useEffect, useRef } from "react";
import type { OGLRenderingContext } from "ogl";
import { prefersReducedMotion } from "@/lib/motion";

/**
 * 배경 은하 — 밤하늘 위에 얹히는 WebGL 별무리 (2026-09-17 오너 요청).
 *
 * <p>2026-09-17에 별을 전부 걷어낸 자리에 들어온다. 걷어낸 쪽은 CSS 그라디언트 별
 * (`app-stars`)과 지구본 엔진이 매 프레임 그리던 별 캔버스였고, 오너가 <b>reactbits.dev의
 * Galaxy</b>를 지목해 그것으로 갈음했다.
 *
 * <h2>왜 별 캔버스로 돌아가지 않았나</h2>
 * <p><b>걷어낸 별이 마우스를 따라다닌 것이 그 요청의 발단이었다.</b> 원본 Galaxy는
 * `mouseInteraction`과 `mouseRepulsion`이 <b>기본으로 켜져 있어서</b> 커서를 따라 별무리가
 * 밀린다. 그대로 얹으면 방금 걷어낸 것을 이름만 바꿔 되돌리는 셈이므로, 이 컴포넌트는
 * <b>포인터 리스너를 아예 걸지 않는다.</b> 관련 uniform은 중앙 고정값으로 넘긴다.
 *
 * <h2>속도와 장수는 따로 줄인다</h2>
 * <p>원본은 속도 손잡이가 셋이다(`speed`·`starSpeed`·`rotationSpeed`). 셋을 각각 낮추면
 * <b>서로의 비율이 깨져 은하가 다르게 보인다</b> — 회전만 멈춘 채 반짝임이 남거나, 깊이만
 * 기어가는 식이다. 그래서 손잡이는 원본값 그대로 두고 <b>셰이더에 넣는 시간을 한 번 줄인다</b>
 * (`TIME_SCALE`). 모든 움직임이 같은 비율로 함께 느려지므로 그림은 원본이고 속도만 다르다.
 *
 * <p>그리는 장수는 별도의 손잡이인 `DRAW_INTERVAL_MS`로 줄인다. 프레임마다 흐른 시간은 계속
 * 더하고 `draw()`만 건너뛰므로, <b>은하의 속도는 그대로이고 중간 그림만 빠진다.</b> 시간까지
 * 멈추면 아래 주기보다 더 느려져 `TIME_SCALE`이 정한 값이 거짓이 된다.
 *
 * <h2>층과 자리</h2>
 * <p><b>`fixed`로 뷰포트를 덮는다.</b> `AppBackground`의 상자는 문서 전체 높이이고 랜딩은 여섯
 * 칸이라, `absolute`로 두면 캔버스가 뷰포트의 여섯 배가 된다. 배경 슬롯(`#globe-backdrop`)이
 * 같은 이유로 `fixed`다.
 *
 * <p><b>지구본보다 뒤다.</b> `ShellFrame`이 `AppBackground`를 배경 슬롯 <b>앞에</b> 놓으므로
 * 이 층은 저절로 지구본 아래에 그려진다(둘 다 z 0이고 순서로 가른다 · `screens.md §3`).
 *
 * <h2>없어도 화면은 완성된다</h2>
 * <p>WebGL 컨텍스트를 못 받거나 `ogl` 청크가 오지 않으면 <b>밤 배경색만 남는다</b>. 장식 한
 * 겹이므로 폴백을 그리지 않는다(`HeroAurora`와 같은 판단이고, jsdom도 이 길로 간다).
 */

/**
 * 시간을 줄이는 비율. **이 컴포넌트에서 가장 중요한 값이다.**
 *
 * <p>1이 원본 속도이고 0이 정지다. 0.05는 <b>원본의 20분의 1</b>이다. 원본에서 이렇게 바뀐다.
 *
 * <pre>
 *   전체 회전 한 바퀴   63초  →  21분
 *   깊이 한 주기        20초  →  6분 40초
 *   흐름 한 주기        10초  →  3분 20초
 *   반짝임 한 주기       1초  →  20초
 * </pre>
 *
 * <p>더 내리면 정지에 가까워진다. 0으로 두는 것과 동작 줄이기(`prefers-reduced-motion`)에서
 * 한 장만 그리는 것은 결과가 같으므로, <b>움직임을 끄고 싶으면 이 값을 0으로 두지 말고</b>
 * 아래 감속 모드 분기를 그대로 쓰는 편이 낫다 — 그쪽은 rAF 루프를 시작조차 하지 않는다.
 */
const TIME_SCALE = 0.05;

/**
 * 그림을 초당 24장으로 제한하는 간격.
 *
 * <p><b>이 셰이더는 한 장이 비싸고 움직임은 느리다.</b> 프래그먼트마다 4개 층의 3×3 셀을
 * 돌며 `Star()`를 36번 계산하므로 비용이 픽셀 수에 그대로 비례한다. 1600×1000 화면이면
 * 한 장에 약 5,760만 번이다. 반면 `TIME_SCALE`이 0.05라 가장 빠른 반짝임도 한 주기가
 * 20초이고, 초당 24장이면 그 사이에 480장을 그린다. 흐름(3분 20초)·깊이(6분 40초)·
 * 회전(21분)은 더 느리므로 반짝임을 기준으로 잡았다.
 *
 * <p>프로덕션 빌드를 헤드리스 Chrome(Intel Iris Xe · ANGLE D3D11)에 올려 `drawArrays` 호출과
 * rAF 간격을 400프레임씩 3라운드 쟀다.
 *
 * <pre>
 *   1600×1000   은하 400장 → 85장    평균 11.73ms → 8.87ms   (85fps → 113fps)
 *   2560×1440   은하 400장 → 111장   평균 25.91ms → 11.60ms  (38.6fps → 86fps)
 * </pre>
 *
 * <p>넓은 화면에서는 이 층만으로 60fps를 지키지 못했다. `TIME_SCALE`을 더 내려 반짝임까지
 * 느려지면 이 상한도 함께 내릴 수 있다. <b>두 값은 움직임의 주기와 그 주기를 나눌 장수로
 * 묶여 있다.</b>
 *
 * <p>⚠️ <b>지난 간격의 초과분을 버리지 않는다.</b> 목표 간격(41.7ms)이 rAF 간격의 배수가
 * 아니므로, 매번 0으로 되돌리면 한 장에 프레임 하나가 통째로 더 붙는다. 60Hz 화면에서는
 * 41.7ms를 처음 넘는 때가 세 번째 프레임인 50.0ms라 <b>초당 24장이 아니라 20장</b>이 된다.
 * 초과분을 다음 장으로 넘기면 장기 평균이 정확히 목표에 맞는다(둘 다 계산으로 확인했고,
 * 위 실측에서 나온 값도 24.0장이다). 다만 한 간격까지만 남겨서, 오래 멈춘 탭이 돌아왔을 때
 * 밀린 장을 몰아 그리지 않게 한다.
 *
 * <p>동작 줄이기(`prefers-reduced-motion`)에서는 rAF 루프를 시작하지 않으므로 이 값은 쓰이지
 * 않는다.
 */
const DRAW_INTERVAL_MS = 1000 / 24;

/**
 * 아래 넷은 **원본 기본값 그대로**다(`starSpeed` 0.5 · `speed` 1.0 · `rotationSpeed` 0.1 ·
 * `density` 1). 속도를 `TIME_SCALE` 하나로 줄이므로 여기를 건드릴 이유가 없고, 건드리면
 * 위에 적은 비율이 깨진다.
 */
const STAR_SPEED = 0.5;
const SPEED = 1.0;
const ROTATION_SPEED = 0.1;
const DENSITY = 1.0;

/**
 * 별빛의 번짐. 원본 기본값(0.3)보다 낮춘다.
 *
 * <p>⚠️ **이 값이 글자의 대비를 깎는다.** 번짐은 넓은 면적을 밝히므로 별 한 점과 달리
 * 글자가 앉는 배경이 된다. 걷어낸 별의 알파 상한이 0.28이었던 것과 같은 이유로 낮게 둔다
 * (`screens.md §2-8`).
 */
const GLOW_INTENSITY = 0.12;

/**
 * 색의 진하기와 색상. 원본은 채도 0에 `hueShift` 140이고, 여기서는 채도를 그대로 두어
 * **흰 별무리로 남긴다.** 색이 있는 빛은 랜딩의 노을빛 구름과 오로라가 이미 갖고 있고,
 * 앱 화면에서는 데이터가 주인공이어야 한다(`AppBackground`의 ⚠️ 문단).
 */
const SATURATION = 0.0;
const HUE_SHIFT = 140;

/** 반짝임의 세기. 원본 기본값(0.3)이다. 주기는 `TIME_SCALE`이 20초로 늘려 둔다. */
const TWINKLE_INTENSITY = 0.3;

/**
 * 원본 셰이더 — React Bits `Backgrounds/Galaxy` (MIT + Commons Clause, © 2026 David Haz).
 * **수식을 고치지 않는다.** 고쳐야 할 것이 생기면 감싸는 쪽에서 uniform으로 넘긴다.
 */
const VERT = /* glsl */ `
attribute vec2 uv;
attribute vec2 position;

varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position, 0, 1);
}
`;

const FRAG = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec3 uResolution;
uniform vec2 uFocal;
uniform vec2 uRotation;
uniform float uStarSpeed;
uniform float uDensity;
uniform float uHueShift;
uniform float uSpeed;
uniform vec2 uMouse;
uniform float uGlowIntensity;
uniform float uSaturation;
uniform bool uMouseRepulsion;
uniform float uTwinkleIntensity;
uniform float uRotationSpeed;
uniform float uRepulsionStrength;
uniform float uMouseActiveFactor;
uniform float uAutoCenterRepulsion;
uniform bool uTransparent;
uniform float uLightMode;

varying vec2 vUv;

#define NUM_LAYER 4.0
#define STAR_COLOR_CUTOFF 0.2
#define MAT45 mat2(0.7071, -0.7071, 0.7071, 0.7071)
#define PERIOD 3.0

float Hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float tri(float x) {
  return abs(fract(x) * 2.0 - 1.0);
}

float tris(float x) {
  float t = fract(x);
  return 1.0 - smoothstep(0.0, 1.0, abs(2.0 * t - 1.0));
}

float trisn(float x) {
  float t = fract(x);
  return 2.0 * (1.0 - smoothstep(0.0, 1.0, abs(2.0 * t - 1.0))) - 1.0;
}

vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

float Star(vec2 uv, float flare) {
  float d = length(uv);
  float m = (0.05 * uGlowIntensity) / d;
  float rays = smoothstep(0.0, 1.0, 1.0 - abs(uv.x * uv.y * 1000.0));
  m += rays * flare * uGlowIntensity;
  uv *= MAT45;
  rays = smoothstep(0.0, 1.0, 1.0 - abs(uv.x * uv.y * 1000.0));
  m += rays * 0.3 * flare * uGlowIntensity;
  m *= smoothstep(1.0, 0.2, d);
  return m;
}

vec3 StarLayer(vec2 uv) {
  vec3 col = vec3(0.0);

  vec2 gv = fract(uv) - 0.5; 
  vec2 id = floor(uv);

  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 offset = vec2(float(x), float(y));
      vec2 si = id + vec2(float(x), float(y));
      float seed = Hash21(si);
      float size = fract(seed * 345.32);
      float glossLocal = tri(uStarSpeed / (PERIOD * seed + 1.0));
      float flareSize = smoothstep(0.9, 1.0, size) * glossLocal;

      float red = smoothstep(STAR_COLOR_CUTOFF, 1.0, Hash21(si + 1.0)) + STAR_COLOR_CUTOFF;
      float blu = smoothstep(STAR_COLOR_CUTOFF, 1.0, Hash21(si + 3.0)) + STAR_COLOR_CUTOFF;
      float grn = min(red, blu) * seed;
      vec3 base = vec3(red, grn, blu);
      
      float hue = atan(base.g - base.r, base.b - base.r) / (2.0 * 3.14159) + 0.5;
      hue = fract(hue + uHueShift / 360.0);
      float sat = length(base - vec3(dot(base, vec3(0.299, 0.587, 0.114)))) * uSaturation;
      float val = max(max(base.r, base.g), base.b);
      base = hsv2rgb(vec3(hue, sat, val));

      vec2 pad = vec2(tris(seed * 34.0 + uTime * uSpeed / 10.0), tris(seed * 38.0 + uTime * uSpeed / 30.0)) - 0.5;

      float star = Star(gv - offset - pad, flareSize);
      vec3 color = base;

      float twinkle = trisn(uTime * uSpeed + seed * 6.2831) * 0.5 + 1.0;
      twinkle = mix(1.0, twinkle, uTwinkleIntensity);
      star *= twinkle;
      
      col += star * size * color;
    }
  }

  return col;
}

void main() {
  vec2 focalPx = uFocal * uResolution.xy;
  vec2 uv = (vUv * uResolution.xy - focalPx) / uResolution.y;

  vec2 mouseNorm = uMouse - vec2(0.5);
  
  if (uAutoCenterRepulsion > 0.0) {
    vec2 centerUV = vec2(0.0, 0.0);
    float centerDist = length(uv - centerUV);
    vec2 repulsion = normalize(uv - centerUV) * (uAutoCenterRepulsion / (centerDist + 0.1));
    uv += repulsion * 0.05;
  } else if (uMouseRepulsion) {
    vec2 mousePosUV = (uMouse * uResolution.xy - focalPx) / uResolution.y;
    float mouseDist = length(uv - mousePosUV);
    vec2 repulsion = normalize(uv - mousePosUV) * (uRepulsionStrength / (mouseDist + 0.1));
    uv += repulsion * 0.05 * uMouseActiveFactor;
  } else {
    vec2 mouseOffset = mouseNorm * 0.1 * uMouseActiveFactor;
    uv += mouseOffset;
  }

  float autoRotAngle = uTime * uRotationSpeed;
  mat2 autoRot = mat2(cos(autoRotAngle), -sin(autoRotAngle), sin(autoRotAngle), cos(autoRotAngle));
  uv = autoRot * uv;

  uv = mat2(uRotation.x, -uRotation.y, uRotation.y, uRotation.x) * uv;

  vec3 col = vec3(0.0);

  for (float i = 0.0; i < 1.0; i += 1.0 / NUM_LAYER) {
    float depth = fract(i + uStarSpeed * uSpeed);
    float scale = mix(20.0 * uDensity, 0.5 * uDensity, depth);
    float fade = depth * smoothstep(1.0, 0.9, depth);
    col += StarLayer(uv * scale + i * 453.32) * fade;
  }

  if (uLightMode > 0.5) {
    float energy = max(max(col.r, col.g), col.b);
    float coverage = clamp(smoothstep(0.0, 0.42, energy) * 0.92, 0.0, 0.92);
    vec3 ink = clamp(col * 0.48, 0.0, 0.82);
    gl_FragColor = vec4(mix(vec3(1.0), ink, coverage), 1.0);
  } else if (uTransparent) {
    float alpha = length(col);
    alpha = smoothstep(0.0, 0.3, alpha);
    alpha = min(alpha, 1.0);
    gl_FragColor = vec4(col, alpha);
  } else {
    gl_FragColor = vec4(col, 1.0);
  }
}
`;

type Ogl = {
  Renderer: typeof import("ogl").Renderer;
  Program: typeof import("ogl").Program;
  Mesh: typeof import("ogl").Mesh;
  Triangle: typeof import("ogl").Triangle;
  Color: typeof import("ogl").Color;
};

export function GalaxyBackground() {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    /*
     * **여기서 jsdom이 걸러진다.** 캔버스로 컨텍스트를 만들어 보는 검사가 더 정확하지만,
     * jsdom은 `getContext()`를 부르는 것만으로 "Not implemented"를 콘솔에 쏟는다.
     * 생성자 자체가 없는지를 먼저 본다(`HeroAurora`와 같은 자리).
     *
     * ⚠️ **`WebGL2RenderingContext`가 아니라 1을 본다.** 이 셰이더는 `#version` 지시자가 없는
     * GLSL ES 1.00이라 WebGL1에서도 컴파일된다 — 오로라와 다른 점이다.
     */
    if (!host || typeof WebGLRenderingContext === "undefined") return;

    /*
     * 비동기로 받아 오는 사이에 컴포넌트가 사라질 수 있다. `disposed`가 그때를 잡고,
     * `stop`은 이미 시작한 루프를 세운다 — 둘 중 어느 쪽이 먼저일지는 정해져 있지 않다.
     */
    let disposed = false;
    let stop: (() => void) | null = null;

    void import("ogl").then(
      ({ Renderer, Program, Mesh, Triangle, Color }) => {
        if (disposed) return;
        /*
         * **컨텍스트 생성은 실패할 수 있다.** GPU가 차단 목록에 있거나 살아 있는 컨텍스트가
         * 이미 상한이면 브라우저가 내주지 않는다. 배경 장식 하나 때문에 화면이 통째로 죽는
         * 것이 최악이므로, 실패하면 은하만 없는 상태로 남는다.
         */
        try {
          stop = start(host, { Renderer, Program, Mesh, Triangle, Color });
        } catch {
          stop = null;
        }
      },
      () => {
        // 청크가 오지 않으면(배포 직후 404·확장의 차단) 은하만 없다.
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
      밤 배경색은 이 컴포넌트가 갖지 않는다 — `AppBackground`의 `app-sky`가 바탕이고
      여기는 그 위에 얹히는 빛이다.
    */
    <div ref={hostRef} aria-hidden className="pointer-events-none fixed inset-0" />
  );
}

function start(host: HTMLDivElement, { Renderer, Program, Mesh, Triangle, Color }: Ogl): (() => void) | null {
  /*
   * `dpr`을 올리지 않는다(기본 1). 별은 1px 점이라 2로 올리면 픽셀 수가 넉 배가 되는 대신
   * 점만 작아진다 — 원본도 `scale = 1`을 적어 두었다.
   */
  const renderer = new Renderer({ alpha: true, premultipliedAlpha: false });
  const gl = renderer.gl;

  /*
   * **투명하게 깐다.** 바탕은 `app-sky`의 밤 배경색이고 이 층은 그 위에 빛만 더한다.
   * 불투명하게 두면 밤 배경색이 가려져 두 층이 같은 일을 두 번 하게 된다.
   */
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);
  // 캔버스는 인라인 요소라 아래에 글꼴 여백이 생긴다.
  gl.canvas.style.display = "block";

  const geometry = new Triangle(gl);
  const program = new Program(gl, {
    vertex: VERT,
    fragment: FRAG,
    uniforms: {
      uTime: { value: 0 },
      uResolution: {
        value: new Color(gl.canvas.width, gl.canvas.height, gl.canvas.width / gl.canvas.height),
      },
      uFocal: { value: new Float32Array([0.5, 0.5]) },
      uRotation: { value: new Float32Array([1.0, 0.0]) },
      uStarSpeed: { value: 0 },
      uDensity: { value: DENSITY },
      uHueShift: { value: HUE_SHIFT },
      uSpeed: { value: SPEED },
      /*
       * **포인터를 듣지 않으므로 중앙에 고정한다**(위 ⚠️ 문단). 세 값이 함께 움직이지 않으면
       * 셰이더의 밀어내기 항이 통째로 0이 된다.
       */
      uMouse: { value: new Float32Array([0.5, 0.5]) },
      uMouseActiveFactor: { value: 0.0 },
      uMouseRepulsion: { value: false },
      uRepulsionStrength: { value: 0.0 },
      uAutoCenterRepulsion: { value: 0.0 },
      uGlowIntensity: { value: GLOW_INTENSITY },
      uSaturation: { value: SATURATION },
      uTwinkleIntensity: { value: TWINKLE_INTENSITY },
      uRotationSpeed: { value: ROTATION_SPEED },
      uTransparent: { value: true },
      /*
       * **원본 모드다**(0). 밝은 쪽으로 섞는 `lightMode`는 흰 바닥을 위한 물러섬이고,
       * 이 서비스의 바닥은 문서 끝까지 밤이다.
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
    program.uniforms.uResolution.value = new Color(
      gl.canvas.width,
      gl.canvas.height,
      gl.canvas.width / gl.canvas.height,
    );
    // 멈춰 있는 동안 크기가 바뀌면 늘어난 그림이 남는다 — 한 장 다시 그린다.
    draw();
  };

  /*
   * **`window`의 `resize`가 아니라 이 상자를 관찰한다.** 모바일 브라우저의 주소창이 접히면
   * 뷰포트 높이가 바뀌는데 그때 `resize` 이벤트는 오지 않는다(`HeroAurora`와 같은 이유).
   */
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  host.setAttribute("data-ready", "true");

  /*
   * **동작 줄이기에서는 한 장으로 끝난다**(010 FR-007 · `lib/motion`). 은하는 읽을 내용이
   * 아니라 배경이므로 멈춘 그림으로 남기는 것이 옳고, 그때 rAF 루프는 아예 시작하지 않는다.
   */
  if (prefersReducedMotion()) {
    return () => {
      observer.disconnect();
      teardown(gl, host);
    };
  }

  /*
   * **흐른 시간을 직접 센다.** rAF가 주는 `t`를 그대로 쓰면 탭이 뒤에 있다 돌아올 때 그
   * 사이에 흐른 만큼 은하가 건너뛴다 — 돌아온 사람에게 배경이 한 번 튀어 보인다.
   *
   * ⚠️ **`TIME_SCALE`을 여기 한 곳에서만 곱한다.** 두 uniform이 같은 시간을 쓰므로 한쪽에만
   * 곱하면 깊이와 나머지가 서로 다른 속도로 흐른다.
   */
  let last = 0;
  let elapsed = 0;
  let sinceDraw = 0;
  let raf = 0;

  const frame = (t: number) => {
    raf = requestAnimationFrame(frame);

    const delta = last === 0 ? 0 : t - last;
    last = t;

    if (document.hidden) return;

    // 시간은 계속 쌓고 그리기만 건너뛴다 — 속도는 그대로 두고 장수만 줄인다.
    elapsed += delta;
    sinceDraw += delta;
    if (sinceDraw < DRAW_INTERVAL_MS) return;
    // 초과분은 다음 장으로 넘기되, 탭 복귀 때 몰아 그리지 않도록 한 간격까지만 남긴다.
    sinceDraw = Math.min(sinceDraw - DRAW_INTERVAL_MS, DRAW_INTERVAL_MS);

    const seconds = elapsed * 0.001 * TIME_SCALE;
    program.uniforms.uTime.value = seconds;
    // 원본과 같은 식이다 — `starSpeed`를 10으로 나눠 깊이의 걸음으로 쓴다.
    program.uniforms.uStarSpeed.value = (seconds * STAR_SPEED) / 10.0;
    draw();
  };
  raf = requestAnimationFrame(frame);

  return () => {
    cancelAnimationFrame(raf);
    observer.disconnect();
    teardown(gl, host);
  };
}

/**
 * 컨텍스트를 놓아 준다.
 *
 * <p><b>캔버스를 지우는 것만으로는 부족하다.</b> 브라우저마다 동시에 살 수 있는 WebGL
 * 컨텍스트 수가 정해져 있어서, 이 층과 랜딩 오로라가 함께 드나들면 가장 오래된 것부터
 * 강제로 잃는다.
 */
function teardown(gl: OGLRenderingContext, host: HTMLDivElement): void {
  host.removeAttribute("data-ready");
  if (gl.canvas.parentNode === host) host.removeChild(gl.canvas);
  gl.getExtension("WEBGL_lose_context")?.loseContext();
}
