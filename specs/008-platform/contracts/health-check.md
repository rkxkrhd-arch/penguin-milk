# Contract: `/health`

이 스펙이 다른 시스템(Jenkins `verify` 스테이지, Nginx Blue-Green 전환, 운영자)에게 보장하는 유일한 HTTP 계약.

## 요청

`GET /health` — `backend-blue`·`backend-green` 각 컨테이너, 인증 불필요.

## 응답

- **200 OK**: 서비스가 요청을 받을 준비가 됨. 필수 의존성(PostgreSQL, Redis) 접속 확인 포함.
- **그 외(4xx/5xx/타임아웃)**: 준비되지 않음으로 취급.

## 계약을 사용하는 곳

| 소비자 | 사용 방식 |
| --- | --- |
| Jenkins `verify` 스테이지(FR-016) | `core` 기동 후 최대 90초(3초 간격 30회, `.gitlab-ci.yml` 폐기 전 검증된 값 유지) 폴링, 실패 시 파이프라인 실패 |
| Nginx Blue-Green(FR-014) | 대기 쪽(idle) 배포 후 `/health` 200을 받아야 upstream 전환. 실패 시 전환하지 않고 대기 쪽만 롤백 |
| 운영자(NF-07) | Prometheus가 응답 지연·에러율 수집 |

## 보장하지 않는 것

- 응답 바디 형식(현재 스텁 단계) — 001-foundation 착수 시 상세 헬스 정보(DB/Redis/Kafka 개별 상태) 확장 여지를 남긴다.
- `core` 밖 서비스(Kafka·Spark 등)의 상태 — 이 엔드포인트는 `core` 프로파일 컨테이너만 책임진다(FR-002).
