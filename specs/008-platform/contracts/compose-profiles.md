# Contract: Docker Compose 프로파일

`docker compose --profile {name} up`이 호출자에게 보장하는 것 (FR-001, FR-002).

## `core`

- **포함**: `postgres`·`redis`·`backend-blue`·`backend-green`·`frontend`·`nginx`
- **보장**: `.env` 없이도(기본값) 기동됨. 이미지 다운로드를 빼면 5분 이내, 메모리 약 3GB 이하로 전부 `Healthy`/`Started`. `frontend`가 `nginx`를 통해 응답.
- **보장하지 않는 것**: Kafka·Spark·HDFS·ai-batch·report-generate 등 `data`/`full` 전용 서비스. **이들을 기동 조건으로 삼는 코드 변경은 Jenkins `verify` 스테이지가 실패시킨다(FR-002).**
- **키가 없는 개발자**: KIS·네이버·DART 키가 없어도 `core`는 뜬다. 목 데이터로 화면·API 개발(FR-005). 키가 필요한 컨테이너는 `data`/`full`에만 있다.

## `data`

- **포함(컨테이너)**: `core` 전체 + `kafka`(`apache/kafka:3.9.2`)·`spark-client`(`apache/spark:3.5.7-scala2.12-java17-python3-r-ubuntu`)·`ai-batch`·`report-generate`·`collector-stream`·`collector-batch`·`consumer`·`scheduler` — 정확한 버전은 `research.md` R5
- **포함하지 않는 것(2026-08-31 변경)**: HDFS+YARN(`namenode`/`datanode`/`resourcemanager`/`nodemanager`)은 이 프로파일이 띄우지 않는다 — **`pm`·`pma`에 네이티브로 상시 설치된 2노드 클러스터**를 전제로 하며, `docker compose --profile data up`은 그 클러스터가 이미 떠 있다고 가정하고 `spark-client`가 `spark-submit --master yarn`으로만 연결한다(`research.md` R3·R7, `adr/0001-server-topology.md`). Standalone `spark-master`/`spark-worker`/`spark-stream` 3종은 폐기 — YARN 클러스터가 안 쓰이는 모순이었다(research.md R7).
- **보장**: Kafka 채널 5개가 지정된 파티션·보존 기간으로 존재(FR-006). `ANTHROPIC_API_KEY`는 `report-generate`에만 존재(FR-011) — 다른 컨테이너에 있으면 기동검사 실패.
- **용도**: 007-pipeline 개발.

## `full`

- **포함**: `data` 전체 + `prometheus`·`grafana`
- **보장**: Grafana 대시보드 4장(시스템/파이프라인/데이터 품질/서비스·통화)이 패널 채워진 상태로 존재(FR-019).
- **용도**: 통합 테스트·발표 시연. 16GB 노트북에서는 컨테이너만 약 9~11GB(HDFS+YARN 네이티브 제외)로 여전히 빡빡함 — 발표용 서버 또는 여유 머신 권장(Edge Case).

## 프로파일 간 계약

`core` ⊆ `data` ⊆ `full`. 상위 프로파일은 하위 프로파일의 서비스를 그대로 포함하며 재정의하지 않는다. 이미지 태그는 전부 패치 버전 고정(FR-003) — `latest` 사용 시 Jenkins `lint` 스테이지가 실패시킨다.
