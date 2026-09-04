"use client";

import { useEffect, useState } from "react";

/** 입력이 멎었다고 볼 때까지 기다리는 시간. 닉네임 검사(FR-004)가 정한 값을 유저 검색도 함께 쓴다. */
export const DEBOUNCE_MS = 300;

/**
 * 입력이 멈춘 뒤의 값. 타이핑 중에는 이전 값을 유지한다.
 *
 * <p>매 글자 요청하면 12자를 넣는 동안 11번을 버리는 요청이 나간다. 300ms는 "실시간"으로
 * 느껴지는 하한이면서 한 단어를 다 치는 시간보다 짧다.
 *
 * <p><b>쓰는 곳이 둘이라 여기로 옮겼다</b>(2026-09-04): 닉네임 중복 검사(`lib/nickname.ts`)와
 * 랭킹의 유저 검색(`app/ranking`). 같은 함수를 두 벌 두면 한쪽만 지연 시간이 바뀌어,
 * 같은 서비스 안에서 어떤 입력은 반응이 빠르고 어떤 입력은 굼뜬 화면이 된다.
 *
 * <p><b>이 훅은 "덜 부르는" 장치이지 "안 부르는" 장치가 아니다.</b> 호출부는 여전히 값이
 * 쓸 만한지(길이 등) 스스로 판단해야 한다 — 지연만으로는 한 글자짜리 요청을 막지 못한다.
 */
export function useDebounced<T>(value: T, delayMs = DEBOUNCE_MS): T {
  const [settled, setSettled] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return settled;
}
