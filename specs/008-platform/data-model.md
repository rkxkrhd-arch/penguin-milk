# Data Model: 008-platform

이 스펙의 "엔티티"는 애플리케이션 도메인 객체가 아니라 **실행 자원**이다(spec.md Key Entities). 아래는 `arch/infra.md`를 이 스펙의 FR에 맞게 정리한 참조 모델이며, 원본이 바뀌면 이 표도 따라 바뀐다.

## 1. 서비스(컨테이너) — 22종, 프로파일 3종 (HDFS+YARN 4종은 네이티브, 아래 별도 절)

| 서비스 | 이미지 계열 | 포트(호스트) | 볼륨 | 프로파일 · 서버 |
| --- | --- | --- | --- | --- |
| `nginx` | `nginx:1.27.5` | 80, 443 | `./nginx/conf.d`(로컬) 또는 `./nginx/{pm,pma}/*.conf`(서버 오버레이), `nginxstate` | core·data·full · pm·pma |
| `nginx-config-init` | `nginx:1.27.5` | — | `nginxstate` | core·data·full — 최초 1회 활성 색상(blue) 기록 |
| `backend-blue` | 자체 빌드(Spring Boot 3) | 18080 (서버: 127.0.0.1) | `./seed:ro` | core·data·full · pm·pma |
| `backend-green` | 자체 빌드(Spring Boot 3) | 18081 (서버: 127.0.0.1) | `./seed:ro` | core·data·full · pm·pma |
| `frontend` | 자체 빌드(Next.js 15 standalone) | 3100 → 컨테이너 3000 (서버: 127.0.0.1) | — | core·data·full · pm·pma |
| `postgres` | `postgres:16.15` | 5432 (서버: 127.0.0.1) | `pgdata` | core·data·full · pm·pma(독립) |
| `redis` | `redis:7.4.11` | 6379 (서버: 127.0.0.1) | `redisdata` | core·data·full · pm·pma(독립) |
| `kafka` / `kafka-init` | `apache/kafka:3.9.2`(KRaft, research.md R5) | 9092 | `kafkadata` | data·full · pm(2026-09-02 미기동, T046) · pma 최종 단계 |
| `spark-client` | `apache/spark:3.5.7-scala2.12-java17-python3-r-ubuntu`(research.md R5) | — | `./jobs`, `pm`의 `/opt/hadoop/etc/hadoop`(RO 마운트) | data·full · pm(`--master yarn`) · pma 최종 단계(`--master local[*]`, R9) |
| `ai-batch` | 자체 빌드(Python, `./ai` 단일 Dockerfile) | — | `./ai`, `./models`, `./data` | data·full · pm만 |
| `report-generate` | 자체 빌드(Python, `./ai`) | — | `./ai`, `./data` | data·full · pm만 — **`ANTHROPIC_API_KEY` 유일 보유** |
| `collector-news-gdelt` | 자체 빌드(Python, `./ai`) | — | `./ai`, `./data/collector-state` | data·full · pm만 |
| `collector-news-rss` | 자체 빌드(Python, `./ai`) | — | `./ai`, `./data/collector-state` | data·full · pm만 |
| `collector-price` | 자체 빌드(Python, `./ai`) | — | `./ai` | data·full · pm · pma 최종 단계(경량) |
| `collector-fx` | 자체 빌드(Python, `./ai`) | — | `./ai` | data·full · pm · pma 최종 단계(경량) |
| `stream-realtime` | 자체 빌드(`infra/stream-realtime` — Spark 이미지 + psycopg·redis) | 7080·7081(드라이버·블록매니저) | `./jobs`, `./ai`, `./infra/stream-realtime`, `./data/spark-ivy`, `./data/stream-checkpoint`, Hadoop conf | data·full · pm(`--master yarn`) · pma 최종 단계(`local[*]`) |
| ~~`collector-stream`~~ | — | — | — | **2026-09-04 폐기** — 한 컨테이너에 데몬 4개를 몰아 두고 `tail -f /dev/null`로 떠 있어 아무것도 수집하지 않았다. 위 4종으로 갈랐다(T054) |
| `collector-batch` | 자체 빌드(Python, `./ai`) | — | `./ai`, `./data` | data·full · pm만 |
| ~~`consumer`~~ | — | — | — | **1차 폐기**(Clarifications 2026-09-02) |
| `scheduler` | 자체 빌드 | — | `./jobs` | data·full · pm만 — **미구현**(FR-012) |
| `prometheus` | `prom/prometheus:v3.7.3` | 9090 | `promdata`, `./infra/prometheus/prometheus.yml`(RO) | full · **pm만**(pma는 원격 scrape, R10). 보존 15일 |
| `grafana` | `grafana/grafana:12.3.1` | 3001 | `grafanadata`, `./infra/grafana/{provisioning,dashboards}`(RO) | full · pm만 — 대시보드 4장 파일 프로비저닝, UI 편집 차단 |
| `pushgateway` | `prom/pushgateway:v1.11.1` | 9091 | — | full · pm만 — 단명 배치·수집 잡이 `PUSHGATEWAY_URL`로 push |
| `node-exporter` | `prom/node-exporter:v1.9.1` | 9100 | `/:/host`(RO) | full · pm만 — 호스트 CPU·메모리·디스크. `pid`·`network_mode: host` |
| `postgres-exporter` | `prometheuscommunity/postgres-exporter:v0.18.1` | 9187 | — | full · pm만 — 커넥션·슬로우 쿼리 |
| `redis-exporter` | `oliver006/redis_exporter:v1.80.0` | 9121 | — | full · pm만 — 메모리·히트율 + `--check-keys`로 TTL 없는 3키 크기 |
| `kafka-exporter` | `danielqsj/kafka-exporter:v1.9.0` | 9308 | — | full · pm만 — 컨슈머 랙(007 스트림 실행 후 값 생김) |

**프로파일 관계**: `core` ⊂ `data` ⊂ `full`. `core` 밖 서비스에 대한 기동 의존은 금지(FR-002) — Jenkins `verify` 스테이지가 이를 검사한다.

**메모리 제한(FR-004, `arch/infra.md §2`)**: kafka 1G · spark-client 1G(실제 연산은 YARN이 배정, research.md R7) · ai-batch 2~4G · report-generate 512M · 기타 1G. 컨테이너 합계 약 8G, `core`만 쓰면 약 3G. 정확한 `mem_limit` 반영은 tasks.md T016·T022~T025 참고. HDFS+YARN은 네이티브라 이 합계에서 제외 — 아래 참고.

### 네이티브 인프라 — HDFS + YARN (컨테이너 아님, 2026-08-31 확정)

`docker-compose.yml`이 관리하지 않는다. `pm`·`pma` OS에 직접 설치하는 2노드 클러스터다(Apache "Cluster Setup" 가이드, `adr/0001-server-topology.md`).

| 서비스 | 위치 | 역할 | 자원 |
| --- | --- | --- | --- |
| NameNode + ResourceManager | `pm` | 마스터 | 서버 전체 |
| DataNode1 + NodeManager1 | `pm` | 로컬 워커 | 서버 전체(마스터와 공유) |
| DataNode2 + NodeManager2 | `pma` | 두 번째 워커 | **`yarn-site.xml`로 캡** — Blue-Green 데모 자원 보호(tasks.md T021) |

`spark-client`(컨테이너, `pm`에서 실행)는 `core-site.xml`/`hdfs-site.xml`/`yarn-site.xml`을 마운트해 `spark-submit --master yarn`으로 이 네이티브 클러스터에 job을 제출한다(tasks.md T022, research.md R7 — Standalone `spark-master`/`spark-worker` 폐기). `ai-batch`·`report-generate`는 Spark/YARN 밖 단일 노드라 이 클러스터와 무관(`arch/ai-pipeline.md §0`) — `pma`가 워커로 참여해도 이 둘은 계속 `pm`에서만 돈다.

방화벽(`ufw`): 절차·규칙의 원본은 Cushion `runbook/hadoop-native-cluster-setup.md §1·§11`. 2026-09-02 현재 pm = 22·80·443 + pma 사설 IP + Docker 브리지 2개, pma = 22·80·443 + pm 사설 IP.

## 2. Kafka 채널 — 5개 (FR-006)

| 토픽 | 파티션 | 보존 | 파티션 키 | 생산자 → 소비자 |
| --- | --- | --- | --- | --- |
| `ingest.news` | 3 | 7d | — | 뉴스 수집기 → Spark Streaming |
| `ingest.price.us` | 3 | 3d | 티커 | 미국 시세 수집기 → Spark Streaming |
| `ingest.price.kr` | 3 | 3d | 티커 | 국내 시세 수집기 → Spark Streaming |
| `ingest.fx` | 1 | 7d | — | 환율 수집기 → Spark Streaming |
| `order.placed` | 3 | 30d | `userId` | Backend → **(1차 소비자 없음** — 004가 체결 직후 동기 갱신, 컨슈머 폐기 2026-09-02. 2차 대비 감사 로그) |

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

**Docker 볼륨**: `pgdata`·`redisdata`·`kafkadata`·`promdata`·`grafanadata`.

**네이티브(HDFS, Docker 볼륨 아님)**: `pm`·`pma` 각 서버의 로컬 디스크 경로(`/opt/hadoop-data/hdfs/namenode`, `/opt/hadoop-data/hdfs/datanode`) — Hadoop 자체 설정(`hdfs-site.xml`)으로 관리.

**Structured Streaming 체크포인트(옛 `streamckpt` Docker 볼륨, 2026-08-31 폐기)**: 이제 실제 HDFS가 있으므로 Docker 볼륨이 아니라 **HDFS 경로**(`hdfs://172.26.6.120:8020/checkpoints/stream`)를 쓴다(research.md R7) — 컨테이너 재생성과 무관하게 보존되고, Structured Streaming의 정석적인 체크포인트 저장 위치다.

## 6. 환경 변수 — 카테고리 (FR-017)

DB·Redis·Kafka 접속 정보, Spark on YARN(`HADOOP_CONF_HOST_DIR`), 구글 OAuth 3종(`GOOGLE_REDIRECT_URI`는 백엔드가 읽지 않음 — 콘솔 등록이 진실), 세션 시크릿, 환율(`KOREAEXIM_API_KEY`), **LLM(`ANTHROPIC_API_KEY` — `report-generate` 전용, 다른 어떤 컨테이너에도 주입 금지)**, AI 배치, 뉴스(NAVER), 재무(DART·EDGAR), 시세(KIS 3종 공용), 시드(`SEED_KRW`), 관측(`PUSHGATEWAY_URL`), **서버 호스트 전용**(`*_PUBLISHED_PORT` 7종, `PM_NGINX_CONF`/`PMA_NGINX_CONF`). 실제 값은 `.env`(git 제외) 또는 서버의 `shared/.env`, 저장소에는 `.env.example`만. 전체 표는 `arch/infra.md §7`.

## 8. 서버 배치 (FR-024, `adr/0001` 2026-09-02)

| | `pm` 172.26.6.120 · j15e103.p.ssafy.io | `pma` 172.26.7.47 · j15e103a.p.ssafy.io |
| --- | --- | --- |
| 브랜치 · 배포 | `dev` → Jenkins `deploy pm`(자동, 로컬 소켓) | `main` → Jenkins `deploy`(승인, `git archive \| ssh`) |
| 컨테이너 | `full` = core + kafka·spark-client·`stream-realtime`·ai-batch·report-generate·collector-*(상시 4종 + 배치 1종)·scheduler + prometheus·grafana | 1단계 `core`. 최종 + kafka · 상시 수집기 경량(`collector-price`·`collector-fx`) · `stream-realtime`(`local[*]`) |
| 네이티브 | Jenkins(컨테이너) · NameNode·ResourceManager·DataNode1·NodeManager1 | DataNode2·NodeManager2(2048MB/1vcore 캡) |
| 데이터 | PostgreSQL A · Redis A · Kafka A · HDFS | PostgreSQL B · Redis B (독립). pm에서 발표 전 수동 1회 파이프라인 테이블 스냅샷(FR-020) |
| 릴리스 | `/home/ubuntu/penguinmilk-deploy/{releases/<sha>,current,shared/.env}` · 프로젝트 `s15p21e103` | 같은 구조 · 프로젝트 `s15p21e103-pma` |
| TLS | 발급 완료, certbot.timer + reload hook | 첫 core 기동 뒤 발급 |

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
