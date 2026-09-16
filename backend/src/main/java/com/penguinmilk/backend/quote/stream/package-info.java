/**
 * 011-realtime-transport — 시세 전파 계층. 수집 채널 → 종목당 최신 값 → 구독자.
 *
 * <p>001 모듈러 모놀리스 안의 하위 패키지 하나다(새 배포 단위 없음 — 헌법 V). 새 표도, 새 캐시 키도,
 * 새 메시지 채널도 만들지 않는다. 기존 {@code ingest.price.*}를 소비만 하고, 현재가 조회 계약
 * ({@code backend.quote.QuoteService})은 스냅샷·대비책으로 그대로 남는다.
 *
 * <h2>이 패키지의 경계</h2>
 *
 * <p><b>전송 방식을 알지 못한다</b>(011 FR-008). 바깥으로 나가는 유일한 통로가
 * {@link com.penguinmilk.backend.quote.stream.QuoteSubscriber} 하나이고, 그 구현이 웹소켓인지
 * SSE인지 테스트 더블인지 이 패키지는 모른다. 그래서 시세 통로(US1)와 자산 통로(US2)가 같은
 * 팬아웃 위에 얹히고 구독 장부·연결 정리·지표가 한 벌로 유지된다.
 *
 * <p>상위 메시징 프로토콜을 얹지 않은 이유가 이것이다({@code research.md} R6) — 그 라우팅은
 * 프로토콜 안에서만 돌아서 시세와 자산이 서로 다른 팬아웃을 쓰게 된다.
 *
 * <h2>상태를 프로세스 밖에 두지 않는다</h2>
 *
 * <p>구독 장부와 컨플레이션 버퍼가 전부 메모리다(FR-032 · research R8). 전제는 <b>트래픽을 받는
 * 백엔드 인스턴스가 항상 하나</b>라는 것이고, {@code deploy/switch-blue-green.sh}가 upstream에
 * 서버를 한 대만 올려 그 전제를 만든다. 여러 인스턴스가 트래픽을 나눠 받게 되는 날 인스턴스 간
 * 전달 계층이 필요해지며, 그 조건은 FR-032에 적혀 있다.
 *
 * <h2>하지 않는 것</h2>
 *
 * <p>랭킹 점수를 쓰지 않는다(FR-010). 상시 스트림 잡이 5초마다 같은 키를 쓰고 있어, 여기서 또 쓰면
 * 쓰기가 배로 늘고 두 값이 갈릴 자리가 생긴다. 총 평가자산 재계산도 이 패키지의 일이 아니다 —
 * 산식은 {@code backend.wallet.AssetValuationService} 하나이고(NF-01) 자산 푸시는 그것을 부르기만 한다.
 *
 * <p>스펙: {@code specs/011-realtime-transport/}. 조사 결정은 같은 디렉터리 {@code research.md}의
 * R3(전파 계층 위치)·R4(소비 정책)·R5(컨플레이션)·R6(전송 구현)·R8(인스턴스 간 공유)에 있다.
 */
package com.penguinmilk.backend.quote.stream;
