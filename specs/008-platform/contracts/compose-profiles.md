# Contract: Docker Compose 프로파일

`docker compose --profile {name} up`이 호출자에게 보장하는 것 (FR-001, FR-002).

## `core`

- **포함**: `postgres`·`redis`·`backend-blue`·`backend-green`·`frontend`·`nginx`
- **보장**: `.env` 없이도(기본값) 기동됨. 이미지 다운로드를 빼면 5분 이내, 메모리 약 3GB 이하로 전부 `Healthy`/`Started`. `frontend`가 `nginx`를 통해 응답.
- **보장하지 않는 것**: Kafka·Spark·HDFS·ai-batch·report-generate 등 `data`/`full` 전용 서비스. **이들을 기동 조건으로 삼는 코드 변경은 Jenkins `verify` 스테이지가 실패시킨다(FR-002).**
- **키가 없는 개발자**: KIS·네이버·DART 키가 없어도 `core`는 뜬다. 목 데이터로 화면·API 개발(FR-005). 키가 필요한 컨테이너는 `data`/`full`에만 있다.

## `data`

- **포함(컨테이너)**: `core` 전체 + `kafka`·`kafka-init`(`apache/kafka:3.9.2`)·`spark-client`(`apache/spark:3.5.7-scala2.12-java17-python3-r-ubuntu`)·`stream-realtime`(같은 Spark 이미지 + psycopg·redis, `infra/stream-realtime`)·`ai-batch`·`report-generate`·상시 수집기 4종(`collector-news-gdelt`·`collector-news-rss`·`collector-price`·`collector-fx`)·`collector-batch`·`scheduler` — 정확한 버전은 `research.md` R5. `consumer`는 1차 폐기(Clarifications 2026-09-02). 舊 `collector-stream` 단일 서비스는 2026-09-04 폐기 — 데몬 4개를 몰아 둔 채 아무것도 실행하지 않았다(T054)
- **포함하지 않는 것(2026-08-31 변경)**: HDFS+YARN(`namenode`/`datanode`/`resourcemanager`/`nodemanager`)은 이 프로파일이 띄우지 않는다 — **`pm`·`pma`에 네이티브로 상시 설치된 2노드 클러스터**를 전제로 하며, `docker compose --profile data up`은 그 클러스터가 이미 떠 있다고 가정하고 `spark-client`가 `spark-submit --master yarn`으로만 연결한다(`research.md` R3·R7, `adr/0001-server-topology.md`). Standalone `spark-master`/`spark-worker`/`spark-stream` 3종은 폐기 — YARN 클러스터가 안 쓰이는 모순이었다(research.md R7).
- **보장**: Kafka 채널 5개가 지정된 파티션·보존 기간으로 존재(FR-006). `ANTHROPIC_API_KEY`는 `report-generate`에만 존재(FR-011) — 다른 컨테이너에 있으면 기동검사 실패.
- **용도**: 007-pipeline 개발.

## `full`

- **포함**: `data` 전체 + 관측 7종 — `prometheus`·`grafana`·`pushgateway`·`node-exporter`·`postgres-exporter`·`redis-exporter`·`kafka-exporter`
- **보장**: Grafana 대시보드 4장(시스템/파이프라인/데이터 품질/서비스·통화)이 파일 프로비저닝으로 등록되고 데이터소스가 `prometheus` uid로 연결된다(FR-019).
- **보장하지 않는 것**: 모든 패널이 값으로 채워지는 것. 파이프라인·데이터 품질 패널은 새벽 배치가 한 번 돌아 Pushgateway에 지표가 들어온 뒤 채워지고, 컨슈머 랙은 007 `stream-realtime`이 상시 실행돼야 값이 생긴다. 배치 컨테이너에 `PUSHGATEWAY_URL`이 비어 있으면 지표는 JSON 로그로만 방출된다(`ai/common/metrics.py`).
- **용도**: 통합 테스트 · **`pm` 관측**(Clarifications 2026-09-02 — Prometheus·Grafana는 pm에만, pma 백엔드는 원격 scrape). 16GB 노트북에서는 컨테이너만 약 9~11GB(HDFS+YARN 네이티브 제외)로 빡빡함 — 서버 또는 여유 머신 권장(Edge Case).

## 프로파일 간 계약

`core` ⊆ `data` ⊆ `full`. 상위 프로파일은 하위 프로파일의 서비스를 그대로 포함하며 재정의하지 않는다. 이미지 태그는 전부 패치 버전 고정(FR-003) — `latest` 사용 시 Jenkins `lint` 스테이지가 실패시킨다.

## 서버 오버레이 (FR-024)

`docker-compose.yml` 본체는 서버 공용이다. 서버별 차이는 `COMPOSE_FILE=docker-compose.yml:deploy/compose.<server>.yml`로 얹는 오버레이와 nginx 설정 파일 선택으로만 표현한다.

| | `pm` | `pma` |
| --- | --- | --- |
| 오버레이 | `deploy/compose.pm.yml` — nginx에 TLS 볼륨(`/etc/letsencrypt`, ACME webroot) + `penguinmilk_jenkins` 외부 네트워크 + **파이프라인 상주**(상시 수집기 4종·`stream-realtime`의 `restart: unless-stopped`, `stream-realtime`의 `yarn`·HDFS 체크포인트 — T054) | `deploy/compose.pma.yml` — nginx에 TLS 볼륨만. 상주 정책은 T048이 넣는다 |
| nginx 설정 | `nginx/pm/http.conf` → 발급 후 `https.conf` (`PM_NGINX_CONF`). `/jenkins/` 프록시 포함 | `nginx/pma/http.conf` → 발급 후 `https.conf` (`PMA_NGINX_CONF`) |
| 프로파일 | `full`(data + 관측) | **1단계 `core`. 최종 `core` + `kafka` + `collector-price`·`collector-fx` + `stream-realtime`(`local[*]`)** — 최종 단계는 오버레이가 아니라 `--profile` 조합으로 표현할지 T048에서 정한다 |
| 프로젝트명 | `s15p21e103` | `s15p21e103-pma` |
| 보장 | 오버레이는 본체의 포트·헬스체크·프로파일을 재정의하지 않는다. `docker compose --profile core config --quiet`가 두 조합 모두 통과해야 한다(`deploy-*.sh`가 배포 전 검사) | 같음 |

