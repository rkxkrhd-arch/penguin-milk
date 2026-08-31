# Data Model: 008-platform

이 스펙의 "엔티티"는 애플리케이션 도메인 객체가 아니라 **실행 자원**이다(spec.md Key Entities). 아래는 `arch/infra.md`를 이 스펙의 FR에 맞게 정리한 참조 모델이며, 원본이 바뀌면 이 표도 따라 바뀐다.

## 1. 서비스(컨테이너) — 22종, 프로파일 3종

| 서비스 | 이미지 계열 | 포트 | 볼륨 | 프로파일 |
| --- | --- | --- | --- | --- |
| `nginx` | `nginx:1.27.x` | 80, 443 | `./nginx/conf.d` | core·data·full |
| `backend-blue` | 자체 빌드(Spring Boot 3) | 18080 | — | core·data·full |
| `backend-green` | 자체 빌드(Spring Boot 3) | 18081 | — | core·data·full |
| `frontend` | 자체 빌드(Next.js) | 3000 | — | core·data·full |
| `postgres` | `postgres:16.x` | 5432 | `pgdata` | core·data·full |
| `redis` | `redis:7.x` | 6379 | `redisdata` | core·data·full |
| `kafka` | `apache/kafka:3.9.2`(KRaft, research.md R5) | 9092 | `kafkadata` | data·full |
| `namenode`/`datanode` | `apache/hadoop:3.4.3`(research.md R3) | 9870 | `hdfs-name`/`hdfs-data` | data·full |
| `resourcemanager`/`nodemanager` | `apache/hadoop:3.4.3` | 8088 | — | data·full |
| `spark-master`/`spark-worker` | `apache/spark:3.5.7-scala2.12-java17-python3-r-ubuntu`(research.md R5) | 8080 | `./jobs` | data·full |
| `spark-stream` | `apache/spark:3.5.7-scala2.12-java17-python3-r-ubuntu` | — | `streamckpt` | data·full |
| `ai-batch` | 자체 빌드(Python) | — | `./models`, `./data` | data·full |
| `report-generate` | 자체 빌드(Python) | — | `./data` | data·full — **`ANTHROPIC_API_KEY` 유일 보유** |
| `collector-stream`/`collector-batch` | 자체 빌드 | — | `./data` | data·full |
| `consumer`/`scheduler` | 자체 빌드 | — | `./jobs` | data·full |
| `prometheus`/`grafana` | `prom/prometheus`, `grafana/grafana` | 9090, 3001 | `promdata`, `grafanadata` | full |

**프로파일 관계**: `core` ⊂ `data` ⊂ `full`. `core` 밖 서비스에 대한 기동 의존은 금지(FR-002) — Jenkins `verify` 스테이지가 이를 검사한다.

**메모리 제한(FR-004, `arch/infra.md §2`)**: kafka 1G · namenode+datanode 1.5G · resourcemanager+nodemanager 1.5G · spark-master 512M · spark-worker 2G×1~2 · spark-stream 1G · ai-batch 2~4G · report-generate 512M · 기타 1G. `full` 합계 약 12~14G, `core`만 쓰면 약 3G. 정확한 `mem_limit` 반영은 tasks.md T016·T018~T022 참고.

## 2. Kafka 채널 — 5개 (FR-006)

| 토픽 | 파티션 | 보존 | 파티션 키 | 생산자 → 소비자 |
| --- | --- | --- | --- | --- |
| `ingest.news` | 3 | 7d | — | 뉴스 수집기 → Spark Streaming |
| `ingest.price.us` | 3 | 3d | 티커 | 미국 시세 수집기 → Spark Streaming |
| `ingest.price.kr` | 3 | 3d | 티커 | 국내 시세 수집기 → Spark Streaming |
| `ingest.fx` | 1 | 7d | — | 환율 수집기 → Spark Streaming |
| `order.placed` | 3 | 30d | `userId` | Backend → 이벤트 컨슈머 |

컨슈머 그룹은 처리 완료 후 수동 오프셋 커밋(재시작 시 유실 방지). 개발 `replication.factor=1`.

## 3. Redis 키 — 10종 (FR-010)

| 키 | 타입 | TTL | 용도 |
| --- | --- | --- | --- |
| `fx:usdkrw` | String | 1h | 환율 게이트 캐시(`getUsdKrwRate()`가 참조) |
| `fx:usdkrw:last` | String | **없음** | stale 폴백용 마지막 성공값 |
| `ranking:live` | ZSET | **없음** | 총 평가자산(원화) 랭킹 — 5초 마이크로배치로 갱신(Clarifications 2026-08-28) |
| `price:us:{ticker}` | String | 60s | 미국 현재가(USD) |
| `price:kr:{ticker}` | String | 60s | 국내 현재가(KRW) |
| `topic:card:{country}:{date}` | List | 1h | 토픽 카드 목록 |
| `topic:report:{topicId}` | String | 6h | 레포트 본문 캐시 |
| `session:{sessionId}` | Hash | 7d | 로그인 세션 |
| `wallet:{userId}` | Hash | 5m | 지갑 스냅샷 |
| `market:open:{market}` | String | 60s | 장 개폐 상태 |

`noeviction` + `maxmemory` 명시 필수 — TTL 없는 두 키(`fx:usdkrw:last`, `ranking:live`)가 축출되면 정확성이 무너진다(Edge Case, FR-010).

## 4. PostgreSQL 핵심 인덱스 — 12개 (FR-009)

`pg_trgm` 확장 필수. 키워드 검색(`idx_keyword_term_trgm`), 토픽 조회(`idx_topic_keyword_kid`·`idx_topic_occurred`·`idx_topic_country_ind`), 종목·차트(`idx_price_date`·`idx_topic_company`), 주문(`idx_order_user`·`idx_order_wallet`), 랭킹(`idx_ranksnap_time`), 2차 대비(`idx_fact_disclosed`, 헌법 VI). 1차 규모(토픽 3천~5천, 시세 약 2만 행)는 파티셔닝 불필요.

## 5. 볼륨

`pgdata`·`redisdata`·`kafkadata`·`hdfs-name`·`hdfs-data`·`streamckpt`(필수 — 없으면 스트림 재시작 시 처음부터 재처리)·`promdata`·`grafanadata`.

## 6. 환경 변수 — 카테고리 (FR-017)

DB·Redis·Kafka 접속 정보, 구글 OAuth 3종, 세션 시크릿, 환율(`KOREAEXIM_API_KEY`), **LLM(`ANTHROPIC_API_KEY` — `report-generate` 전용, 다른 어떤 컨테이너에도 주입 금지)**, AI 배치, 뉴스(NAVER), 재무(DART·EDGAR), 시세(KIS 3종 공용), 시드(`SEED_KRW`). 실제 값은 `.env`(git 제외), 저장소에는 `.env.example`만.

## 7. 상태 전이 — Blue-Green

```
[blue: active, green: idle]
  → green에 새 버전 배포
  → green /health 통과?
      No  → green 롤백, blue 그대로 active (전환 없음)
      Yes → nginx upstream을 green으로 전환·reload
          → [green: active, blue: idle]  (다음 배포는 blue가 대상)
```

전환 중 요청 실패 0건(FR-014, SC-003). DB 마이그레이션은 두 버전이 동시에 존재하는 구간을 가정해 앞뒤 호환이어야 한다(FR-015).
