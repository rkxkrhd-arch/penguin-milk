# SPEC 008 인수인계

작성 2026-09-07 새벽, **갱신 2026-09-07 07:30 KST**. 이 문서는 담당자가 자리를 비운
사이 다른 팀원이 SPEC 008 마감을 그대로 이어받기 위한 것이다. 상태는 그날그날 바뀌므로,
이어받은 사람은 §3을 먼저 실측으로 갱신한 뒤 §6 순서를 따른다.

관련 문서: `specs/008-platform/tasks.md`(태스크 상태), `spec.md`(요구사항), `adr/0001`(서버
배치). 커밋/MR 본문 규칙은 `mr` 스킬, 한국어 문서 문체는 `fluent-korean`.

---

## 1. 현재 한 줄 상태

**2026-09-08 갱신(2차): T048까지 닫혔다 — pma 최종 프로파일이 실기동으로 검증됐다.**
오너가 pma `shared/.env`에 `KIS_*`·`KOREAEXIM_API_KEY`를 채워 재배포했고(main #8 SUCCESS,
릴리스 `a1933c8`) 여섯 서비스가 다 떴다. 그 과정에서 **`local[*]`인데 체크포인트가 pm
HDFS로 가던 결함**을 찾아 `file:///`로 고쳤다(MR !232). 지금 남은 008 작업은 자율로 못
고치는 NF-01 머지 차단 게이트(§5)뿐이다. 아래 1차 갱신 내용은 이력으로 남긴다.

<details><summary>2026-09-08 1차 갱신</summary>

**2026-09-08 갱신: dev→main 머지와 pma 배포가 끝나 T048·T057·FR-018 pma가 닫혔다.**
pm은 `8a96d62`(dev HEAD), pma는 `8f78c7c`(= main HEAD)를 들고 있고 Jenkins dev #12·main #6이
모두 SUCCESS다. **pm Prometheus 타깃이 10/10 UP**이 됐다 — pma 백엔드·호스트 지표가 사설망으로
실제로 들어온다. 열린 MR은 없다. 남은 것은 (a) 오너가 pma `shared/.env`에 `KIS_*`·
`KOREAEXIM_API_KEY`를 넣고 재배포해야 pma 수집기·스트림 3종이 뜬다(그때 T048 메모리 만재
실측이 닫힌다), (b) 자율로 못 고치는 NF-01 머지 차단 게이트(§5). 아래 옛 요약은 이력으로 남긴다.

</details>

<details><summary>2026-09-07 시점 요약</summary>

**NOT COMPLETE — 그러나 pm 쪽은 거의 끝났다.** MR !197~!203이 dev에 머지돼 Jenkins dev
#125 SUCCESS로 pm에 배포됐다(`91adec1`). T050 배치 체인이 실데이터로 전 단계 관통,
T060 인덱스 재측정 PASS, T054d·T060 `[x]`. 남은 것은 (a) `pipeline-daily.sh` 국가 코드
수정(MR !205) 머지 후 스케줄러 통짜 관통 1회, (b) **dev→main 머지(MR !204) + pma 배포**
— T048·T057·FR-018 pma는 pma가 `main`에서 배포되므로 이게 선행이다, (c) 자율로 못 고치는
NF-01 머지 차단 게이트(§5).

</details>

---

## 2. 오늘(2026-09-06~07) 완료한 작업

### T031② — NF-01 "실패 시 dev 머지 차단"이 실제로 강제되는지 검증

- **한 일**: `jobs/stream_realtime.py:total_asset_krw`에 Money 규약 위반(포지션별 반올림)을
  넣은 임시 브랜치로 MR !196을 만들고, CI가 그것을 잡아 머지가 막히는지 확인한 뒤 MR을 닫았다.
- **검증 결과**:
  - pm `ai-batch` 컨테이너에서 `ai/tests/test_valuation.py::test_sum_then_round_once` →
    `AssertionError: assert 200 == 201`로 실패한다. **CI 테스트 로직 자체는 회귀를 잡는다.**
  - Jenkins `penguinmilk` 멀티브랜치 `config.xml` 실측 — discovery 트레잇이
    `RegexSCMHeadFilterTrait ^(dev|main)$` 하나뿐이고 `OriginMergeRequestDiscoveryTrait`가
    없다. **feature 브랜치 MR에는 파이프라인이 아예 붙지 않는다**(브랜치 잡은 `dev`·`main` 둘뿐).
  - GitLab API — 프로젝트 `only_allow_merge_if_pipeline_succeeds=false`,
    `external_status_checks`·`approval_rules` 둘 다 404(이 GitLab 티어 미지원).
  - `scripts/ci/detect-changes.sh` — `jobs/*`를 `data`로만 분류. NF-01 산식이 있는
    `jobs/stream_realtime.py`만 바뀐 커밋은 `run-ai-tests.sh`를 돌리지 않는다.
- **결론**: NF-01 테스트는 dev에 **머지된 뒤** dev 빌드에서야 돈다 — 차단 시점이 지난 뒤다.
  게이트가 강제되지 않는다. → §5, §4 T031 참조.
- **MR**: !196(close). 배포 서버: 없음(임시 브랜치, 머지 안 함).

### T050 차단 해소 — 새벽 배치 ③단계 `financial_normalize.py`

- **한 일**: pm `daily-2026-09-05.log`·`daily-2026-09-06.log`에서 새벽 배치 체인이 이틀
  연속 ③단계에서 `ModuleNotFoundError: No module named 'psycopg'`로 죽는 것을 발견했다.
  `financial_normalize.py`는 Spark 없이 psycopg로 PG에 직접 upsert하는데 `spark-client`
  (apache/spark) 이미지에 psycopg가 없다. `infra/spark-client/Dockerfile`을 신설해
  `psycopg[binary]==3.3.4`만 얹고, compose를 `build:`로, `deploy-pm.sh`에 `--build`를,
  `detect-changes.sh`에 `infra/spark-client/*` 매핑을 추가했다.
- **검증 결과**: pm에서 후보 이미지를 별도 태그로 빌드 → `import psycopg` OK(3.3.4) →
  `financial_normalize.py` 단독 실행 **`financial_normalize: 48 snapshots upserted` rc=0**.
  후보 이미지·임시 파일 정리 완료, 기존 스택 무영향 확인.
- **MR**: !197 (머지됨, pm #125 배포). `spark-client`에 psycopg 3.3.4 실측.

### T048 — pma 최종 프로파일

- **한 일**: `docker-compose.yml`의 `kafka`·`kafka-init`·`collector-price`·`collector-fx`·
  `stream-realtime`·`node-exporter` 여섯 서비스에 `"pma"` 프로파일을 추가했다(전용 집합 —
  ai-batch·report-generate·collector-batch·collector-news-*·scheduler·spark-client·
  prometheus·grafana·기타 exporter는 제외, adr/0001). `deploy/compose.pma.yml`이 여섯
  서비스에 `restart: unless-stopped`를 붙이고 `stream-realtime`을 `STREAM_MASTER=local[*]`·
  `STREAM_CHECKPOINT=/checkpoint/stream_realtime`·`STREAM_DRIVER_HOST=""`로 덮는다.
  `deploy/deploy-pma.sh`가 `data`·`models` shared 심링크 + 체크포인트 디렉터리
  `chmod 777`(스트림 이미지 uid 185) + `kafka`→`kafka-init`→`node-exporter`→(KIS·수출입은행
  키가 `.env`에 있으면)`collector-price`·`collector-fx`·`stream-realtime` 순 bring-up을 한다.
- **검증 결과**: pma에서 브랜치 스냅샷으로 `docker compose --profile core --profile pma config`가
  13종을 포함해 통과. `stream-realtime` → `local[*]`·`/checkpoint/stream_realtime`,
  `node-exporter` → `restart: unless-stopped`·`network_mode: host`. `bash -n deploy-pma.sh` 통과.
  **실기동·메모리 실측은 pma 배포 후에 해야 한다.**
- **MR**: !198 (dev 머지됨). pma 실기동은 dev→main(!204) + pma 배포 승인 후.

### T057 — pma PostgreSQL 백업

- **한 일**: pma에 scheduler가 없으므로(adr/0001) 호스트 crontab으로 백업한다.
  `deploy/deploy-pma.sh`가 배포 끝에 `03:30 KST` cron 줄을 멱등 등록하고(태그로 기존 줄
  제거 후 재삽입), `COMPOSE_PROJECT_NAME=s15p21e103-pma`·`BACKUP_DIR=<shared>/data/backups`·
  `POSTGRES_DB/USER`(`.env`에서 읽어 리터럴로 박음)를 주고 `current` 심링크 경유로
  `infra/backup/pg_backup.sh`를 부른다. 첫 배포에서 1회 실행해 검증한다. `pg_backup.sh`는
  이미 환경 변수로 파라미터화돼 있어 로직 변경 없음(헤더 주석만 pma 경로 추가).
- **검증 결과**: `bash -n`·`sh -n` 통과. **cron 등록·첫 덤프는 pma 배포 후에 실측해야 한다.**
- **MR**: !199 (dev 머지됨). pma cron·첫 덤프는 pma 배포 후.

### 문서 감사

- **한 일**:
  - `tasks.md` T054d `[ ]` → `[x]`. 본문에 2026-09-06 실측 통과 근거가 이미 있었고 부모
    T054의 "T054a~f 전부 통과" 선언과 모순이었다. 오늘 pm 재확인(유닛 `active`+`enabled`,
    `DOCKER-USER` 12규칙).
  - `spec.md` SC-007·FR-006·US2 Acceptance #4·FR-018 — "컨슈머 그룹 오프셋 커밋 / 수동
    커밋"을 "HDFS 체크포인트(`offsets/N`·`commits/N`)"로 정정. `stream-realtime`은 Spark
    Structured Streaming이라 Kafka 컨슈머 그룹에 커밋하지 않는다(pm `kafka-consumer-groups.sh
    --list` 빈 목록 실측). FR-018에 "Kafka 컨슈머 랙 패널은 현재 채울 수 없다 — 커밋 주체
    없음" 명시. **요구사항을 약화한 것이 아니라 문구를 구현에 맞춘 것이다.**
  - `plan.md` "서비스 22종" → "26종"(+ `"pma"` 프로파일, 프로파일 4종).
  - `.env.example` `WAREHOUSE_ROOT` — pm이 `webhdfs://<nn>:9870/warehouse` 형을 써야 하는
    이유 주석.
  - `tasks.md` Notes에 감사 요약과 "저장소 밖 pm 운영 설정"(YARN AM% 0.5, WAREHOUSE_ROOT
    webhdfs, T054f 항목) 추가. T031·T050·T048·T057·T060 본문에 2026-09-06 진행 상황 반영.
- **MR**: !200 (머지됨). 배포 서버: 없음(문서).

### 2026-09-07 추가 (dev 머지·배포 이후)

- **MR !202** `fix(007)` — `ScoringEngineIT.scores_on_a_later_run_once_the_close_arrives`가
  KST 자정~오전 CI에서 flaky(dev #123 차단). 테스트가 `LocalDate.now()`(JVM/UTC)로 T+1
  날짜를 잡는데 엔진 `scoreT1()`은 `marketDate(executed_at, Asia/Seoul)`을 쓴다 — 15:00~24:00
  UTC에 빌드가 돌면 하루 어긋난다. #114~#122 통과·#123 첫 실패, backend 코드 무변경으로
  flaky 확정. 테스트가 `ScoringEngine.marketDate("KR", OffsetDateTime.now())`를 쓰게 수정.
  pm Jenkins 컨테이너에서 19:36 UTC(플레이크 창)에 `ScoringEngineIT` 전체 `BUILD SUCCESSFUL`
  검증. **머지됨.**
- **MR !203** `fix(008)` — MR !197이 `spark-client`를 `image:`→`build:`로 바꾸며
  `scripts/check-image-tags.sh`의 하드코딩 이미지 목록을 안 고쳐 dev #124 `lint` 실패.
  `apache/spark:3.5.7` require_ref를 `infra/spark-client/Dockerfile`·`infra/stream-realtime/Dockerfile`로
  옮기고 두 파일을 `:latest` 검사 대상에 추가. **머지됨.**
- **Jenkins dev #125 SUCCESS** — `test`(백엔드 800 + AI 319) · `lint` · `verify`(core 기동) ·
  `deploy pm` 완주. pm `current` = `91adec1`, `spark-client` = `penguinmilk/spark-client:3.5.7`
  + `psycopg 3.3.4` 실측.
- **T050 관통 검증** — `pipeline-daily.sh 2026-09-07` 실행: ③b `financial_normalize: 48
  snapshots upserted`(psycopg 수정 실동작), 그러나 ④ batch.run이 5개국 "입력 없음:
  raw/news/KR/…"로 끝나고 ⑤ report.run `FileNotFoundError`. **두 번째 결함**: `pipeline-daily.sh`
  `COUNTRIES` 기본값이 대문자(`KR US …`)인데 `etl_news.py`는 `country=kr`(소문자)로 쓰고
  `batch.run`·`report.run`은 `["kr",…]`로 읽는다. **MR !205**로 `COUNTRIES`를 소문자로.
  소문자 수동 실행 검증: batch.run kr 13토픽/us 140/cn 5/jp 0/de 2 → HDFS `topics/`·PG `topic`,
  report.run(실 GMS) 108요청·성공 101/실패 7·PG titled kr 10/us 88/cn 3/de 2, 40자 초과 0.
- **T060 `[x]`** — `keyword` 7,556행에서 `search_index_ab.py --allow-ddl` 재측정:
  인덱스 있음 p95 188.4ms(PASS) / 없음 315.5ms, **개선폭 p95 1.67배**. A/B/A로 드리프트
  아닌 인덱스 효과 확정. `infra/nf-tests/results.md` AC5 갱신. (T050 동시 부하에서 먼저
  돌렸을 땐 484ms FAIL — FR-021 종단 측정은 부하 없는 조건 전제, T061.)
- **dev→main 릴리스 MR !204** 생성 — 165커밋·290파일. pma 최종 형상 배포 목적. **미머지.**
- **MR !205** `fix(008)` pipeline 국가 코드 — **미머지.**

---

## 3. 현재 서버 상태 (2026-09-08 14:55 KST 기준 — 이어받은 사람이 실측으로 갱신할 것)

| 항목 | 값 |
|---|---|
| pm current commit | **`8a96d62`** (= dev HEAD, Jenkins dev #12로 배포) |
| pma current commit | **`a1933c8`** (= main HEAD) — pma 최종 프로파일 실기동(T048 완료) |
| Jenkins dev 최신 | **#12 SUCCESS** (`8a96d62`). |
| Jenkins main 최신 | **#8 SUCCESS** (`a1933c8`). #5는 `deploy-pma.sh` 프로파일 결함으로 FAILURE(§3 scrape 항목). |
| dev↔main 차이 | main이 dev보다 머지 커밋 4개 앞. dev에만 있는 것은 없다. |
| 열린 MR | **없음.** !224·!225·!227·!232(관측·CI·pma 프로파일·체크포인트)와 !226·!228·!230·!233(릴리스) 머지 완료. |

### pm 컨테이너 (25종 + jenkins)

전부 `Up`. #125 `deploy pm`으로 data/full 스택 재생성됨. **`spark-client` 이미지 =
`penguinmilk/spark-client:3.5.7`**(자체 빌드), `python3 -c "import psycopg"` → `3.3.4` 실측.
`stream-realtime` `RestartCount=0`·`restart=unless-stopped`.
`kafka-init`·`nginx-config-init` = `Exited(0)`(1회용 잡, 정상).
※ pm에 정체 불명 유휴 컨테이너 5개(`affectionate_panini` 등 `Created` 상태) — 008과 무관,
건드리지 않았다.

### pm Prometheus scrape

**타깃 10/10 UP** (2026-09-08 실측). `backend-pm`(blue/green) · `backend-pma` · `kafka` ·
`node{pm}` · `node{pma}` · `postgres` · `redis` · `pushgateway` · `prometheus`.

pma 두 타깃은 pma 배포로 풀렸다. **가는 길에 결함 둘이 있었고 둘 다 관측 설정이 아니라 전달
경로의 문제였다.** ① `deploy-pma.sh`가 pma 프로파일을 `--profile pma` **단독**으로 검증해서 첫
pma 배포(main #5)가 승인 3초 뒤 `service "collector-price" depends on undefined service
"postgres"`로 죽었다 — `postgres`의 프로파일이 `core`·`data`·`full`이라 `pma`에 없는데
수집기·스트림이 거기에 `depends_on`을 걸고 있다. `set -eu` 아래라 kafka·node-exporter
bring-up이 한 줄도 실행되지 않았다(MR !227로 `--profile core --profile pma`로 맞췄다).
② `scripts/ci/detect-changes.sh`에 `infra/prometheus/*`·`infra/grafana/*` 케이스가 없어 관측
설정만 고친 커밋이 `APP_CHANGED=false`가 되고 배포 스테이지가 걸러졌다 — 대시보드 패널을
추가한 MR !224가 dev에 머지되고도 서버에 반영되지 않았다(MR !225로 `OBSERVABILITY_CHANGED`
신설). **관측 설정만 바꾸는 커밋을 낼 때 이 두 자리를 기억할 것.**

### pm HDFS / Kafka / PostgreSQL

- HDFS: `Live datanodes (2)`, 617.86 GB. `/warehouse`에 `raw/news`·`topics` 2026-08-26~28
  (Phase 0) + **2026-09-07**(T050 관통) 5개국.
- Kafka 오프셋 합: `ingest.news` ~47K · `ingest.price.kr`·`ingest.price.us` ~75K씩 · `ingest.fx` 1
  · `order.placed` 0. 수집기 4종 정상 발행 중.
- PostgreSQL: `topic` ~1,460(2026-09-07분 171 포함) · `keyword` **7,556** · `financial_snapshot`
  48 · `daily_price` ~18,900.
- 새벽 배치: **T050 관통 완료** — `pipeline_daily_result{partition="2026-09-07"} 0`.
  09-05·09-06 cron은 `1`(psycopg로 실패했던 것, !197 배포 전). 무인 05:30 cron은 MR !205
  머지 전까지 대문자 국가 코드로 계속 실패한다.

### pm 저장소 밖 운영 설정 (배포로 반영 안 됨 — 재설치 시 다시 해야 함)

- YARN `yarn.scheduler.capacity.maximum-am-resource-percent = 0.5`
  (`/opt/hadoop/etc/hadoop/capacity-scheduler.xml`, 백업
  `capacity-scheduler.xml.bak-20260906-101710`). 기본 0.1이면 `stream-realtime` AM 하나가
  AM 예산을 다 먹어 새벽 배치 ETL AM이 ACCEPTED에서 굶는다.
- pm `shared/.env` `WAREHOUSE_ROOT=webhdfs://172.26.6.120:9870/warehouse` — 컨테이너 안
  `ai-batch`·`backfill`·`quality`가 pyarrow WebHDFS로 HDFS를 읽는 경로.
- pm `shared/.env` `STREAM_DRIVER_PORT`·`STREAM_BLOCKMANAGER_PORT`(`172.26.6.120:7080/7081`),
  `docker-postgres-allowlist.service`(active + enabled 확인) — T054f.

### pma 상태

- 컨테이너 **11종**: core 6종 + `pma-kafka`(healthy) + `pma-node-exporter` +
  **`pma-collector-price`·`pma-collector-fx`·`pma-stream-realtime`**(2026-09-08 신규).
  `pma-kafka-init`·`pma-nginx-config-init` `Exited(0)`. unhealthy 0 · restarting 0 ·
  RestartCount 전부 0. 메모리는 컨테이너 합 **2.10 GiB** / 호스트 사용 4.72 GiB · 여유 10.70 GiB.
- **스트림 체크포인트는 pma 로컬이다** — `shared/data/stream-checkpoint/stream_realtime/`에
  `offsets/`·`commits/`가 쌓인다(uid 185). 2026-09-08 첫 기동에서는 `STREAM_CHECKPOINT`가
  스킴 없는 `/checkpoint/...`라 `/opt/hadoop-conf`의 `fs.defaultFS`(`hdfs://172.26.6.120:8020`)로
  해소돼 **pm HDFS로 갔고**, pma 자신의 DataNode에 컨테이너가 못 닿아 쓰기마다 60초를 버렸다
  (`ConnectTimeoutException` 40건, 마이크로배치 ~2분/회). `file:///`를 명시해 고쳤다(MR !232) —
  지금은 `resolved to hdfs://` 0건 · 타임아웃 0건 · 배치 간격 5~6초(트리거 설계값 5초).
  **pm HDFS의 `/checkpoint/stream_realtime`(파일 40개, 최신 mtime 05:49 UTC)은 버려진 것이라
  정리 대상이다** — pm 자신의 스트림은 `/checkpoints/`(복수)를 쓰므로 겹치지 않는다.
- 실데이터: `ingest.price.kr`·`ingest.price.us` **각 1,080**, 스트림이 Redis에 `price:*`
  **48키**(샘플 `price:KR:316140 = 34000|34200|1788846873`, 실측 43초 전). 수집기 ERROR 0건.
  **`ingest.fx`는 0 · `fx_rate` 1행** — `collector-fx`가 오류 없이 다음 수집
  (`2026-09-09 11:00 KST`)을 기다리는 중이라 환율 경로만 아직 관통하지 않았다.

<details><summary>2026-09-08 12:25 시점 pma 상태</summary>

- 컨테이너 **8종**: core 6종(`pma-backend-blue/green`·`pma-frontend`·`pma-nginx`·
  `pma-postgres`·`pma-redis`) + **`pma-kafka`**(healthy) + **`pma-node-exporter`**.
  `pma-nginx-config-init`·`pma-kafka-init` Exited(0)(1회용 잡, 정상).
- 메모리: 4 GiB 사용 / 11 GiB 여유. 8종 실사용 합 1.23 GiB. `--profile core --profile pma`
  13종의 `mem_limit` 합은 8,128 MiB이고 oneshot 둘을 빼면 상주 상한 **7,552 MiB ≈ 7.38 GiB**
  — 스펙의 "≈7 GiB"와 맞는다. 수집기·스트림 3종이 아직 없어 만재 실측은 아니다.
- `https://…/health` 200. **`/prometheus`는 pm에서 200, pma 자기 자신에서는 403** —
  `location = /prometheus`의 `allow 172.26.6.120; deny all;`이 의도대로 동작한다.
  `node-exporter` :9100도 pm에서 200.
- 호스트 crontab **1줄**(`penguinmilk-pma-pg-backup`, T057). `shared/data/` 생성됨
  (`backups/`·`stream-checkpoint/` 포함).
- `shared/.env`: `KIS_APP_KEY`·`KIS_APP_SECRET`·`KIS_ACCOUNT_NO`·`KOREAEXIM_API_KEY`가
  **여전히 빈 값**(2026-09-08 실측). `KIS_ENV=prod`만 있음. 그래서 `deploy-pma.sh:153`이
  수집기·스트림을 건너뛰고 로그로 알린다 — **오너가 채워야 하는 유일한 남은 선행조건**이다.
- ufw active. 9100 **개별** 규칙은 없지만 `172.26.6.120`(pm)에서 오는 것을 **포괄 허용**하는
  규칙이 있어 node-exporter scrape가 통한다 — 추가 작업이 없다(옛 기록의 "9100 허용 규칙
  없음"은 이 포괄 규칙을 놓친 것이다).

</details>

---

## 4. 아직 남은 SPEC 008 작업

### T048 — pma 최종 프로파일 ✅ 2026-09-08 완료

- **완료 판정 셋을 실측으로 대조했다**(릴리스 `a1933c8`, main #8 SUCCESS): ① 여섯 서비스
  `Up`(`kafka` healthy · `node-exporter` · `collector-price` · `collector-fx` ·
  `stream-realtime` running, `kafka-init` `Exited(0)`), unhealthy 0 · restarting 0 ·
  RestartCount 전부 0. ② 스트림이 `local[*]`로 마이크로배치를 돌고 체크포인트가 **pma 로컬
  볼륨**의 `offsets/`·`commits/`(0..3)에 쌓인다. ③ 컨테이너 메모리 합 **2.10 GiB**(호스트
  사용 4.72 GiB / 여유 10.70 GiB) — 상주 상한 7.38 GiB, 스펙 "≈7G" 충족.
- **하류까지 실데이터로 확인했다**: `ingest.price.kr`·`ingest.price.us` 504 → **1,080**,
  Redis `price:*` **48키**(샘플 43초 전). 수집기 ERROR·Traceback 0건.
- **환율 경로만 미관통**: `ingest.fx` 0 · `fx_rate` 1행. `collector-fx`가 오류 없이 다음
  수집(`2026-09-09 11:00 KST`)을 예약하고 대기 중이다 — 완료 판정에 없는 항목이라 과제는
  닫았지만, 내일 11시 이후 `fx_rate` 증가를 한 번 확인해 두면 좋다.
- **두 번째 결함을 여기서 찾았다**: `local[*]`인데 체크포인트가 pm HDFS로 갔다.
  `STREAM_CHECKPOINT`가 스킴 없는 절대 경로라 `fs.defaultFS`로 해소된 것이고, FR-024가
  막으려던 pm 의존이 조용히 생긴 상태였다. `file:///` 명시 + `submit.sh` 가드에 `file://`
  허용으로 고쳤다(MR !232·!233). 자세한 경위와 배포 후 실측은 §3 pma 상태에 있다.

<details><summary>2026-09-08 12:25 시점 기록 (키 대기 중)</summary>

- **닫힌 것 둘**: ① 실기동 — pma 릴리스 `8f78c7c`로 `kafka`·`node-exporter`가 떴다
  (§3 pma 상태). ② `stream_realtime.py`는 마스터 URL을 하드코딩하지 않는다 —
  `jobs/stream_realtime.py:243`이 `SparkSession.builder.appName("stream-realtime")
  .getOrCreate()`뿐이고 `.master(` 호출은 0건, 마스터는 `infra/stream-realtime/submit.sh`
  `:19,71`이 `STREAM_MASTER`를 `--master`로 넘겨 정한다(pma의 `local[*]` 오버라이드가 먹는다).
- **남은 것 하나**: 오너가 pma `shared/.env`에 `KIS_APP_KEY`·`KIS_APP_SECRET`·
  `KOREAEXIM_API_KEY`를 넣고 재배포하면 `deploy-pma.sh:153`이 `collector-price`·
  `collector-fx`·`stream-realtime`을 올린다. **그때 메모리를 다시 재면 이 항목이 닫힌다**
  (지금은 8종 1.23 GiB로 만재가 아니다. 상주 상한 계산은 §3).
- **첫 배포는 실패했다**: `deploy-pma.sh`의 프로파일 검증 결함(MR !227). 경위는 §3의
  "pm Prometheus scrape" 항목에 적었다 — 같은 실수를 다시 하지 않으려면 그쪽을 볼 것.

</details>

<details><summary>2026-09-07 시점 기록</summary>

- **어디까지**: 코드 완료(MR !198), pma에서 compose config 13종 통과 실측.
- **왜 아직 `[ ]`**: 실기동·메모리 실측·`stream_realtime.py` 마스터 URL 하드코딩 여부
  확인이 안 됐다. dev 머지 → dev→main 머지 → Jenkins pma 배포 승인이 선행이다.
- **다음 사람이 할 일**: 배포 후 `ssh pma 'docker ps'`로 kafka·kafka-init·collector-price·
  collector-fx·stream-realtime·node-exporter 기동 확인 → `docker stats --no-stream`로 pma
  총 메모리 사용이 15 GiB의 절반 이하인지 → `docker logs s15p21e103-pma-stream-realtime-1`에
  `master=local[*]`이고 YARN·pm 주소가 없는지 확인.
- **완료 판정**: 여섯 컨테이너 `Up`(collector-price는 KIS 키 있어야), 스트림이 `local[*]`로
  마이크로배치를 돌리고 체크포인트 `/checkpoint/stream_realtime`에 `offsets/`·`commits/`가
  생김, pma 총 메모리 ≤ ~7 GiB.

</details>

### T057 — pma PostgreSQL 백업 ✅ 2026-09-08 완료

- pma 배포가 cron을 등록하고 첫 덤프까지 만들었다. 완료 판정 세 줄 모두 실측으로 통과:
  `crontab -l`에 `penguinmilk-pma-pg-backup` 줄 존재, 덤프
  `pg-penguinmilk-20260908-032301.dump` **121 KB**, `pg_backup.log`에
  `완료: 120KB · 테이블 24개`, `pg_restore --list`가 `TABLE DATA` **24건**을 읽는다.
  pm T035 실측(118 KB·24 테이블)과 자릿수가 맞는다.

<details><summary>2026-09-07 시점 기록</summary>

- **어디까지**: 코드 완료(MR !199), `bash -n`·`sh -n` 통과.
- **왜 아직 `[ ]`**: cron 등록·첫 덤프가 pma 배포 후에만 확인된다.
- **다음 사람이 할 일**: 배포 후 `ssh pma 'crontab -l'`에 `penguinmilk-pma-pg-backup` 줄
  확인 → `ls -la ~/penguinmilk-deploy/shared/data/backups/`에 `pg-penguinmilk-*.dump` 확인 →
  `cat …/backups/pg_backup.log`에서 "완료: NKB · 테이블 N개" 확인.
- **완료 판정**: cron 줄 존재, 덤프 파일 1KB 초과, `pg_restore --list`가 테이블을 읽음
  (pm T035 실측 118 KB·24 테이블과 자릿수 대조).

</details>

### FR-018 — pma 백엔드·호스트 지표 원격 scrape ✅ 2026-09-08 완료

- **타깃 10/10 UP.** 완료 판정 두 줄 모두 통과 — `backend-pma`·`node{pma}`가 `up`이고,
  Grafana 데이터소스 프록시로 질의해 pma 호스트 CPU(79.3%)·가용 메모리(11.6 GiB)·루트
  여유(286 GiB)·load(1.5)·네트워크 수신과 pma 백엔드 JVM 힙(70 MiB)·요청률이 값을 돌려준다.
  pm에서 `https://172.26.7.47/prometheus` 200, `http://172.26.7.47:9100/metrics` 200.
- 관측 대시보드에는 이때 패널 6개를 함께 더했다(MR !224) — 백엔드 UP/DOWN·4xx·JVM GC 부하·
  GC 평균 일시정지·JVM 스레드·호스트 네트워크. 지표는 이미 수집되고 있었는데 패널이 없어
  PromQL을 직접 쳐야 보이는 상태였다.

<details><summary>2026-09-07 시점 기록</summary>

- **어디까지**: nginx/pma `location = /prometheus`는 dev의 `52366b8`에 있음. node-exporter는
  T048로 pma에 올라감. 둘 다 dev→main 머지 + pma 배포가 있어야 반영.
- **왜 아직 `[ ]`(FR-018 완전 충족 아님)**: 현재 pm Prometheus에서 `backend-pma`·`node{pma}`
  DOWN.
- **다음 사람이 할 일**: dev→main 머지 + pma 배포 + pma ufw 9100 허용 후,
  `ssh pm 'curl -s http://localhost:9090/api/v1/targets | grep -A2 backend-pma'`와 `node`
  `instance:pma`가 `"health":"up"`인지.
- **완료 판정**: 두 타깃 모두 UP, Grafana 시스템 대시보드에 pma 호스트 CPU/메모리/디스크
  패널이 값을 표시.

</details>

### T050 — 새벽 배치 체인 `pipeline-daily.sh` 관통 1회 ✅ 2026-09-07 완료

- `docker exec -e PIPELINE_COUNTRIES="kr us cn jp de" s15p21e103-scheduler-1
  /opt/scheduler/pipeline-daily.sh 2026-09-07` → `=== Mon Sep 7 07:24:05 KST 2026 완료 ·
  164초 ===`, Pushgateway `pipeline_daily_result{partition="2026-09-07"} 0`.
- 산출물: HDFS `raw/news` 5국×2 part + `topics/country=*/date=2026-09-07` `_SUCCESS`,
  PG `topic` 171건(titled 115), `financial_snapshot` 48.
- **남은 것 없음** — 단, 스크립트 기본 `COUNTRIES`가 아직 대문자라 무인 05:30 cron은
  MR !205 머지 전까지 계속 실패한다. !205 머지·배포 후 다음 05:30 로그가
  `daily-<날짜>.log`에서 `완료`로 끝나는지 한 번 확인하면 확실하다.

### T031 — US3 시나리오 검증(NF-01 차단 + pma green 무중단)

- **어디까지**: 무중단은 pm에서 실측(224k 표본 5xx 0). NF-01 차단은 원인 규명 완료(§2 T031②).
- **왜 아직 `[ ]`**: ① NF-01 게이트가 실제로 강제되지 않음(§5) ② pma green 무중단 리허설은
  pma가 main 경로로 재배포돼야 가능.
- **다음 사람이 할 일**: ① §5의 NF-01 게이트 결정 후 다시 산식 깨는 MR로 차단 실증 ②
  pma 배포 후 `infra/nf-tests/switch_probe.py`로 pma에서 blue↔green 전환 리허설(요청 흘리며),
  5xx 0건 실측(SC-003 기준 500회).
- **완료 판정**: ① 산식 깨는 MR이 실제로 머지 불가 상태가 됨 ② pma 전환 표본 500회 이상에서
  5xx 0건.

### T015 · T027 · T036 · T045 — quickstart 시나리오 재실행

- **어디까지**: 조각별로는 태스크 수행 중 다 돌았으나, `quickstart.md`의 깨끗한 재실행 +
  실측값 기록이라는 SDD 산출물이 없다.
- **왜 아직 `[ ]`**: T045는 "릴리스 전 통합 검증"이라 위 배포들이 끝난 뒤에 의미가 있다.
- **다음 사람이 할 일**: 위 T048·T050·FR-018·T031이 초록불이 된 뒤 `specs/008-platform/
  quickstart.md`의 US1~US5를 순서대로 실행, 각 단계 실측값(US1 5분·3GB, US2 data 프로파일
  관통, US4 대시보드 4장·백업·스냅샷, US5 6종)을 `infra/nf-tests/results.md` 형식으로 기록.
- **완료 판정**: US1~US5 각 Independent Test가 통과하고 실측값이 문서에 남음.

### T060 — AC5 인덱스 개선폭 재측정 ✅ 2026-09-07 완료

- `keyword` 7,556행에서 `search_index_ab.py --allow-ddl --requests 80 --concurrency 3`
  (pm load 1.48): 인덱스 있음 p95 **188.4ms**(PASS) / 없음 315.5ms / A/B/A 재측정 220.6ms.
  **개선폭 p95 1.67배·p50 1.7배.** 인덱스 자동 복원 확인. `infra/nf-tests/results.md` AC5 갱신.
- 주의: T050 체인 동시 부하(load 2.6)에서 먼저 돌렸을 땐 p95 484.6ms(FAIL). FR-021 종단
  측정은 부하 없는 조건 전제(T061).

---

## 5. 내가 직접 하지 않고 남긴 작업 (권한·팀 영향)

### Jenkins BuildKit 전환 적용 (S15P21E103-219) — **코드는 준비됨, 적용은 사람이**

`infra/jenkins/`의 두 파일은 MR로 들어가 있지만 **운영 Jenkins에는 아직 적용하지
않았습니다.** 컨테이너를 다시 띄워야 하고 그 사이 빌드가 끊기기 때문입니다.

2026-09-10 pm A/B 실측입니다. 같은 컨텍스트·같은 호스트에서 ai 이미지 7종을 쟀습니다.

| 단계 | classic | BuildKit |
| --- | --- | --- |
| 증분 7종 동시(CI에서 겪는 경로) | 180초 | **7초** |
| 5종 웜 계보 | 841초 | 3초 |
| 콜드 단일 ai-batch | 232초 | **338초** (콜드는 더 느리다) |

#### 적용 순서

조용한 시간에 합니다. 각 단계를 확인하고 다음으로 넘어갑니다.

1. Jenkins에서 `penguinmilk-deploy-dev` 잡을 **Disable**합니다. 전환 중에 배포가 끼지
   않게 하는 것입니다.
2. 실행 중인 빌드가 없는지 확인합니다.
3. `cd <레포>/infra/jenkins && docker compose up -d --build`
4. Jenkins가 뜰 때까지 기다립니다. healthcheck의 `start_period`가 60초입니다.
   `docker ps`에서 `healthy`가 될 때까지 봅니다.
5. **워밍업 빌드를 사람이 먼저 돌립니다. 이 단계를 건너뛰지 마십시오.**

       cd "$(readlink /home/ubuntu/penguinmilk-deploy/current)"
       docker compose --profile data build
       docker compose --profile core build

   **BuildKit은 레거시가 만든 레이어를 캐시로 인식하지 못합니다.** 워밍업 없이 켜면
   전환 후 첫 CI와 첫 배포가 전부 콜드로 돌아 각각 10분 이상 길어집니다. 그 비용을
   CI가 아니라 사람이 미리 치르는 것입니다.
6. `penguinmilk-deploy-dev` 잡을 **Enable**합니다.

#### 확인

- 다음 빌드의 이미지에 `com.docker.compose.image.builder=classic` 라벨이 **없어야**
  합니다: `docker inspect -f '{{index .Config.Labels "com.docker.compose.image.builder"}}' s15p21e103-ai-batch`
- `AI_CHANGED`가 켜진 빌드의 이미지 빌드 시간(종전 296초)
- `deploy-pm.sh` 경로도 정상인지 — 빌드 호출 12곳 중 6곳이 배포 스크립트에 있습니다

#### 롤백

`infra/jenkins/compose.yml`의 `DOCKER_BUILDKIT`을 `"0"`으로 바꾸고 `docker compose up -d`
합니다. **Dockerfile을 되돌리거나 이미지를 다시 지을 필요가 없습니다.** buildx 플러그인이
들어 있어도 이 값이 `"0"`이면 레거시 빌더로 돕니다.

되돌린 뒤 첫 빌드가 한 번 콜드일 수 있습니다. 레거시가 BuildKit이 만든 레이어를 캐시로
쓸 수 있는지는 확인하지 못했습니다.

#### 새로 생기는 운영 항목

BuildKit은 `/var/lib/docker/buildkit`에 자체 캐시를 쌓습니다. 증가 속도는 측정하지
않았습니다. 디스크가 조이면 `docker builder prune`으로 정리합니다.


### Jenkins CD 잡 `penguinmilk-deploy-dev` 생성 (T065, S15P21E103-214) — **머지 직후 필요**

2026-09-10에 CI와 pm 배포를 잡 두 개로 나눴다. `Jenkinsfile`은 검증만 하고, pm 배포는
새 `Jenkinsfile.deploy`가 맡는다. **잡 생성은 레포에서 할 수 없으므로 사람이 만들어야
한다.** 만들기 전까지 CI는 정상 통과하지만 pm 자동 배포가 돌지 않는다(CI 로그에
"pm 배포 요청에 실패했다"가 남고 빌드는 SUCCESS로 끝난다 — 검증 결과와 배포 예약을
분리한 의도적 동작이다).

T064 MR이 dev에 머지된 **뒤에** 만든다. 그 전에는 dev에 `Jenkinsfile.deploy`가 없어
잡이 스크립트를 읽지 못한다.

    Jenkins → New Item → 이름 `penguinmilk-deploy-dev` → Pipeline → OK
    Pipeline → Definition: Pipeline script from SCM
      SCM: Git
      Repository URL: 멀티브랜치 `penguinmilk`와 같은 HTTPS 주소
      Credentials: gitlab-api-token
      Branches to build: */dev
      Additional Behaviours: **Shallow clone을 쓰지 않는다**
      Script Path: Jenkinsfile.deploy
    Build Triggers: 아무것도 켜지 않는다 (CI가 build 스텝으로 부른다)
    Save

잡 이름을 다르게 지으려면 `Jenkinsfile`의 `build job: '/penguinmilk-deploy-dev'`도 같이
고쳐야 한다. 잡이 멀티브랜치 폴더 안이 아니라 최상위에 있어야 그 경로가 맞다.

Shallow clone을 끄는 이유는 CD가 "CI를 통과한 최신 SHA"를 체크아웃하기 때문이다. 그
커밋이 클론에 없으면 배포를 거부한다 — 다른 것을 배포하는 것보다 거르는 편이 안전하다.

만든 뒤 확인할 다섯 가지는 `tasks.md` T065에 적어 두었다.


### NF-01 강제 게이트 (헌법 IX · FR-016 · T031②) — **가장 큰 남은 blocker**

현재 "NF-01 실패 시 dev 머지 차단"이 강제되지 않는다(§2 T031② 참조). 고치려면 아래 셋을
**이 순서로** 해야 한다. 팀 전체 워크플로에 영향이 크므로 오너/CI 담당이 결정한다.

1. **Jenkins `penguinmilk` 멀티브랜치 설정 변경**(Jenkins 관리자): discovery에
   `Origin Merge Request` 추가(`OriginMergeRequestDiscoveryTrait`, 전략 "Merging the merge
   request with the current target branch revision"), `RegexSCMHeadFilterTrait`를 MR head
   (`MR-*`)도 통과하도록 조정. 이렇게 하면 gitlab-branch-source 플러그인이 MR 파이프라인
   상태를 GitLab commit status로 자동 보고한다. Jenkins 잡 설정은 저장소에 코드로 있지 않다
   (`infra/jenkins/init.groovy.d/`에는 executor 설정만) — **`runbook/ci-cd-status.md`에
   변경을 기록해야 한다.**
2. **GitLab 프로젝트 설정** `only_allow_merge_if_pipeline_succeeds = true`(Maintainer 이상).
   **1번이 된 다음에** 켠다 — 지금 켜면 파이프라인이 없는 모든 MR이 막혀 전 팀이 멈춘다.
3. **`scripts/ci/detect-changes.sh`**에 `jobs/*) ai=true` 추가(작은 코드 변경, 일반 MR로
   가능). `backend/*`만 `Nf01FxConsistencyIT`를 돌리는 것도 같은 성격의 구멍이나, 산식이
   두 곳(`jobs/`·`backend/`)에 있어 둘 다 항상 돌게 하려면 별도 판단이 필요하다.

### pma `shared/.env` secret 추가 (오너) ✅ 2026-09-08 완료

`ssh pma`로 `~/penguinmilk-deploy/shared/.env`에 pm에서 다음을 복사(값 노출 주의):
`KIS_APP_KEY`, `KIS_APP_SECRET`, `KIS_ACCOUNT_NO`, `KOREAEXIM_API_KEY`.
없으면 pma `collector-price`(기동 거부)·`collector-fx`·`stream-realtime`이 안 뜨고
`deploy-pma.sh`가 "키 없어 건너뛴다"를 찍는다. 키를 넣고 배포를 다시 돌리면 완성된다.

### pma 방화벽 규칙 (오너/인프라) ✅ 추가 작업 없음

9100 **개별** 규칙은 없지만 pma ufw에 `172.26.6.120`(pm)에서 오는 것을 **포괄 허용**하는
규칙이 이미 있어(`ALLOW 172.26.6.120  # pm - hadoop master`) scrape가 통한다. `node{pma}`
타깃 **UP** 실측 확인(2026-09-08). 개별 규칙으로 좁히려면 별건으로 판단한다.

<details><summary>원래 지시</summary>

`ssh pma 'sudo ufw allow from 172.26.6.120 to any port 9100 proto tcp'`.
pm Prometheus가 pma node-exporter(T048)를 사설망으로 scrape하는 통로. 없으면 FR-018의
`node{pma}` 타깃이 계속 DOWN이다.

</details>

### dev→main 머지 + Jenkins main→pma 배포 승인 (오너) ✅ 2026-09-08 수행

2026-09-08에 !226·!228·!230·!233으로 네 번 돌았고 pma는 `a1933c8`까지 왔다. 절차는 그대로다 —
릴리스 MR 머지 → `penguinmilk/main` 빌드 → `deploy` 스테이지의 **승인 버튼**. `deploy` 앞의
`test`·`lint`·`verify`는 자동으로 도니 그게 초록인지 먼저 본다.

**주의 둘.** ⓐ executor가 1개라(`infra/jenkins/init.groovy.d/executors.groovy`) dev 빌드가
돌고 있으면 main 빌드는 `Waiting for next available executor`로 큐에 앉는다 — 승인 버튼이
안 보이는 것이 정상이고 dev가 끝날 때까지 기다린다. ⓑ **릴리스 MR을 머지하기 전에 dev 빌드
결과를 본다.** 2026-09-08에 !233을 `dev #15`가 끝나기 전에 머지했고 그 빌드가 실패로
끝났다(아래 후속 관찰). main #8이 통과해 결과적으로 문제는 없었지만 순서가 틀렸다.

<details><summary>2026-09-07 시점 지시 (MR !204 기준)</summary>

**dev→main 릴리스 MR !204가 이미 생성돼 있다**(dev 165커밋). 리뷰 후 머지하면 Jenkins
`penguinmilk/main` 빌드가 생기고, `deploy` 스테이지에서 **승인 버튼**을 누르면 pma에
배포된다. main 3회(D1·D5·D7) 원칙의 한 번을 여기 쓴다. `deploy` 승인 전까지 `test`·
`lint`·`verify`는 자동으로 돈다 — 그게 초록인지 먼저 본다.

</details>

### 후속 관찰·정리 대상 (2026-09-08 T048 종료 시점에 남긴 것)

1번은 지금 아무것도 깨뜨리지 않아서 남겨 둔 것이고, **고치지 않은 이유까지 적어 둔다.**
2번은 2026-09-18에 재발해서 고쳤으므로 경위를 그대로 남겨 둔다.

**1. pm HDFS `/checkpoint/stream_realtime` — legacy, 정리 대상**

pma 스트림이 2026-09-08에 `STREAM_CHECKPOINT` 스킴 누락으로 pm HDFS에 만든 경로다
(경위는 §3 pma 상태). MR !232로 체크포인트가 pma 로컬로 옮겨졌으므로 **이 경로는 더는
쓰이지 않는다** — 배포(05:50 UTC) 이후 새 쓰기가 없는 것을 확인했다(파일 40개, 최신
mtime 05:49 고정).

- **지우지 않은 이유**: pm의 상태를 삭제하는 일이고, 지금 아무것도 깨뜨리지 않는다.
  pm 자신의 스트림은 `/checkpoints/`(**복수**)를 쓰므로 이름이 겹치지 않는다.
- **지울 때**: `ssh pm '/opt/hadoop/bin/hdfs dfs -rm -r /checkpoint'`. 지우기 전에
  `hdfs dfs -ls -R /checkpoint`의 최신 mtime이 여전히 옛 시각인지(= 아무도 쓰지 않는지)
  확인하고, pma 스트림 로그에 `resolved to file:/`가 찍히는지도 함께 본다.
- **경로 이름이 한 글자 차이**라 `/checkpoints`를 지우면 pm 스트림이 죽는다. 단수/복수를
  두 번 확인할 것.

**2. `verify`에서 `backend-blue`가 unhealthy로 죽던 문제 (2026-09-18 해소)**

2026-09-08 `penguinmilk/dev #15`가 `verify` 스테이지에서 실패했다.

```
05:34:38  penguinmilk-ci-15-backend-blue-1 Started
05:35:35  Error dependency backend-blue failed to start
          dependency failed to start: container ...backend-blue-1 is unhealthy
```

그때는 flaky로 보고 손대지 않았다. 같은 커밋 집합으로 돈 `main #8`이 `verify`를
통과했고, 그 시각 pm은 pma 이미지 빌드(torch·kiwipiepy)로 부하가 높았기 때문이다
(load 약 5.6). 임계값을 올리는 것은 실제 기동 회귀를 가리는 거래이므로, 한 번의
실패만으로는 근거가 부족하다고 판단했다.

**2026-09-18 `dev #205`에서 같은 실패가 재발했고, 이번에는 원인을 확정했다.**

```
12:18:50  penguinmilk-ci-205-backend-blue-1 Started
12:20:58  Error dependency backend-blue failed to start
          dependency failed to start: container ...backend-blue-1 is unhealthy
```

- **백엔드가 죽은 것이 아니라 아직 뜨는 중이었다.** compose가 남긴 문구가
  `is unhealthy`이고 `exited`가 아니므로, 판정이 난 128초 시점에 JVM은 살아 있었다. #205가 담은 커밋은
  프런트엔드만 바꿨고 백엔드 소스에는 한 줄도 닿지 않았으며, 바로 앞 빌드인 #204는 같은
  백엔드로 `verify`를 통과했다.
- **CI의 기동 조건은 로컬과 다르다.** `verify`가 `down --volumes`로 끝나기 때문에 다음
  빌드의 `pgdata`는 항상 빈 볼륨이고, Flyway가 마이그레이션 14개를 처음부터 전부 돌린다.
  2026-09-18에 유휴 개발 PC에서 재 보니, 기존 DB에서는 Spring Boot가 13초에서 17초
  사이에 떴지만 빈 DB에서는 34.3초가 걸렸고 `/health`가 첫 200을 돌려줄 때까지는 39초가
  걸렸다.
- **판정 창이 110초였다.** `start_period` 60초에 `interval` 5초를 `retries` 10회만큼
  더한 값이다. 빈 DB 기동에 드는 39초가 부하 때문에 세 배로 늘어나면 이 창을 넘긴다.
  #205가 선 자리가 정확히 그 지점이고, 그 빌드에서 호스트가 실제로 느렸다는 증거도
  남아 있다(#204와 비교하면 build가 2분 23초에서 6분 36초로, test가 48초에서 16분
  19초로 늘었다).
- **메모리 한도는 원인이 아니다.** 같은 재현에서 `--memory 1g` 안의 컨테이너가
  `OOMKilled=false`로 정상 기동했다.

**고친 내용**: `docker-compose.yml`의 `backend-blue`와 `backend-green` 양쪽에서
`start_period`를 60초에서 180초로 올렸다(총 판정 창 230초). 이 변경은 정상 기동을 조금도
늦추지 않는다. 유예 기간 중에 healthcheck가 한 번 성공하면 그 순간 바로 `healthy`로
바뀌기 때문이고, 180초를 넣고 재 봤을 때 40초에 `healthy`가 되는 것을 확인했다. 넓힌
값이 비용을 치르는 자리는 정말로 죽은 백엔드의 사망 판정이 늦어지는 것 하나뿐이며, 그
비용은 CI에서 실패가 조금 늦게 드러나는 정도다.

**이어서 볼 것**: `verify`는 빌드 번호를 compose 프로젝트 이름에 넣기 때문에 빌드마다
`penguinmilk-ci-<번호>-{backend-blue,backend-green,frontend}` 이미지를 새로 만드는데,
`down --volumes --remove-orphans`는 이미지를 지우지 않고 파이프라인 어디에도 정리 단계가
없다. #205에서 호스트가 전반적으로 느렸던 배경에 이 누적이 있는지는 pm의 디스크 사용량과
빌드 캐시를 재 봐야 안다.

---

## 6. 다음 팀원이 바로 실행할 순서

1. **MR !205 머지** — `fix(008)` pipeline 국가 코드(소문자). 머지되면 Jenkins dev가
   돌고 pm에 배포된다(`deploy pm` 스테이지). 이후 무인 05:30 cron이 완주한다.
   확인: 다음 `daily-<날짜>.log` 마지막 줄이 `완료`.
2. **선행조건 3종** — (a) pma `~/penguinmilk-deploy/shared/.env`에 pm에서
   `KIS_APP_KEY`·`KIS_APP_SECRET`·`KIS_ACCOUNT_NO`·`KOREAEXIM_API_KEY` 복사(§5, 현재 빈 값),
   (b) `ssh pma 'sudo ufw allow from 172.26.6.120 to any port 9100 proto tcp'`(§5),
   (c) 없음.
3. **dev→main 릴리스 MR !204 머지** — 리뷰 후 Merge. Jenkins `penguinmilk/main` 빌드가
   생기는지, `test`·`lint`·`verify`가 `SUCCESS`인지 확인(`deploy` 스테이지는 승인 대기로 멈춤).
4. **pma 배포 승인** — Jenkins `penguinmilk/main`의 `deploy` 스테이지 **승인 버튼**.
   완료 후 `ssh pma 'docker ps'`에 `kafka`·`kafka-init`·`collector-price`·`collector-fx`·
   `stream-realtime`·`node-exporter` 추가, `readlink ~/penguinmilk-deploy/current`가 새 main 커밋.
5. **T048 실측** — `ssh pma 'docker stats --no-stream'`로 총 메모리 ≤ ~7 GiB,
   `docker logs s15p21e103-pma-stream-realtime-1`에 `master=local[*]`(YARN·pm 주소 없음),
   체크포인트 `~/penguinmilk-deploy/current/data/stream-checkpoint/stream_realtime/`에
   `offsets/`·`commits/` 생성. → `tasks.md` T048 `[x]`.
6. **T057·FR-018 실측** — `ssh pma 'crontab -l'`에 `penguinmilk-pma-pg-backup` +
   `ls ~/penguinmilk-deploy/shared/data/backups/`에 덤프(§4 T057). `ssh pm 'curl -s
   localhost:9090/api/v1/targets'`에서 `backend-pma`·`node{pma}` `health=up`(§4 FR-018).
   → `tasks.md` T057 `[x]`, FR-018 충족.
7. **T031① + quickstart(T045)** — pma에서 `infra/nf-tests/switch_probe.py`로 blue↔green
   전환 리허설(5xx 0, 500회 이상). 그 뒤 `quickstart.md` US1~US5를 통합 재실행해
   `infra/nf-tests/results.md` 형식으로 실측 기록(T015·T027·T036·T045). NF-01 차단 실증(§5)은
   오너/CI 담당 결정 후.

---

## 7. 절대 다시 하지 않아도 되는 것

- **T054 전체(T054a~T054f)** — 2026-09-06 pm 실측으로 관문 종료. 오늘은 T054d 체크박스만
  `[x]`로 맞췄다(근거는 본문에 이미 있었음). 생산자 4종 발행, `stream-realtime` 재시작
  연속성(`docker kill`·`kill -9`·상주 루프), 방화벽 유닛, `.env` 선행 조건 전부 검증됨.
- **007 Phase 0 실데이터 관통** — gdelt_archive → etl_news → batch.run 3일×5국 →
  report.run(실 GMS) → quality.measure. 결함 6건 수정 MR !191~!195가 dev에 반영됨.
  HDFS `/warehouse`에 2026-08-26~28 산출물이 남아 있다.
- **pm에서 이미 검증된 것**: ETL HDFS write, batch.run WebHDFS read(`resolve_fs`),
  report.run title 40자 clamp, Kafka 채널 5개 지속성(`KAFKA_LOG_DIRS`), Redis maxmemory,
  LLM 키 격리(report-generate만 GMS_KEY 보유), Prometheus 타깃 7종 UP, Grafana 대시보드 4장,
  pm 백업(T035, 118 KB·24 테이블), pm→pma 스냅샷 dump(T047, 69 KB).
- **이번에 해결된 버그**: `financial_normalize.py` psycopg 결손(MR !197), tasks.md T054d
  체크박스 지연, spec.md SC-007/FR-006/FR-018 문구, plan.md 서비스 수.

---

## 8. 알려진 이슈지만 008 blocker가 아닌 것

- **007 GMS 레이트리밋** — 90일 풀 백필 시 `report.run` 실패율(3일치 재실행 후 titled
  72~96%). `LLM_CONCURRENCY` 인하 / 백오프 강화는 007·운영 판단. 008 마감과 무관.
- **노이즈 비율 48%** — 007 T068의 알려진 값(품질 밴드 기준 30% 초과). 007 소관.
- **90일 실발행 백필** — 아직 안 함. 007 범위. 008은 파이프라인이 "돈다"만 책임진다.
- **T054a의 `collector-price` KIS `EGW00201` 백오프** — 초당 거래건수 한도. 발행은 되고
  있으며 주기·종목 수 조정은 007 소관.
- **SC-005 AC3** — 조회 지연 저하 목표가 오너 결정으로 p95 → p50 유지로 재정의됨(T059).
  실측 p50 +5.0%로 새 기준 통과. `[x]` 유지가 맞다.
- **SC-006 restore 리허설** — 스냅샷 `dump`는 검증됨, `restore`는 발표 전 리허설이 첫 실행
  (T047). 이번 마감에 필수 아님.
- **pm certbot 자동 갱신 1회 미관측** — hook은 설치됨, 인증서 만료 2026-11-29(T028b).

---

## 9. 체크박스 현황

### 오늘 새로 `[x]` 된 항목

- **T054d** (방화벽) — 본문에 2026-09-06 실측 통과 근거(유닛 `active`+`enabled`,
  `systemctl restart` exit 0, `DOCKER-USER` 12규칙)가 이미 있었고, 오늘 pm 재확인. 부모
  T054의 "T054a~f 전부 통과" 선언과의 모순도 해소.

### 2026-09-07 새로 `[x]` 처리한 항목

- **T050** — `docker exec scheduler /opt/scheduler/pipeline-daily.sh 2026-09-07`이
  `=== 완료 · 164초 ===` + `pipeline_daily_result{partition="2026-09-07"} 0`. HDFS
  raw/news·topics 5국, PG topic 171건(titled 115), financial_snapshot 48. `PIPELINE_COUNTRIES`
  오버라이드로 실행(스크립트 기본값 소문자화는 MR !205 — 무인 05:30 cron이 완주하려면 필요).
- **T060** — `keyword` 7,556행에서 재측정, 인덱스 있음 p95 188.4ms(PASS)·개선폭 1.67배.

### 여전히 `[ ]`인 항목 (7개)

| 태스크 | `[ ]`인 이유 |
|---|---|
| T015 | quickstart US1 통합 재실행·실측 미수행 (릴리스 게이트) |
| T027 | quickstart US2 통합 재실행·실측 미수행 (릴리스 게이트) |
| T031 | NF-01 게이트 미강제(§5) + pma green 무중단 리허설 미수행 |
| T036 | quickstart US4 통합 재실행·실측 미수행 (릴리스 게이트) |
| T045 | quickstart US1~US5 통합 재실행 — 위 배포들 완료가 선행 |
| T048 | pma 최종 프로파일 코드는 완료(MR !198, dev 반영), 실기동·메모리 실측 미수행 — dev→main(MR !204) + pma 배포 선행 |
| T057 | pma 백업 코드는 완료(MR !199, dev 반영), cron 등록·첫 덤프 실측 미수행 — pma 배포 선행 |

### `[x]` 유지가 맞는지 재확인한 항목

- T047(스냅샷 restore 미실행), T041(AC3 미달·AC5는 T060으로 해소), T028b·T029e(TLS 자동
  갱신 1회 미관측), T053(테스트는 CI에서 돌지만 차단 게이트는 T031로 추적) — 전부 태스크
  자체 범위는 충족했고 잔여가 본문에 명시돼 있어 `[x]` 유지가 맞다.

---

## 10. 다음 담당자에게 가장 중요한 3줄

1. SPEC 008은 **NOT COMPLETE**지만 pm 쪽은 거의 끝났다 — MR !197~!203 dev 머지·pm
   배포(#125) 완료, T050 배치 체인 실데이터 완주·T060 PASS·T054d·T050·T060 `[x]`. 남은
   dev MR은 **!205**(pipeline 국가 코드) 하나.
2. **핵심 선행 = dev→main 머지(MR !204) → Jenkins pma 배포 승인.** T048·T057·FR-018 pma는
   pma가 `main`에서 배포되므로 이게 안 되면 못 닫는다. 그 전에 pma `.env`에 KIS·수출입은행
   키 + pma `ufw allow from 172.26.6.120 to any port 9100 proto tcp`(둘 다 §5).
3. **NF-01 "실패 시 머지 차단"이 강제되지 않는다**(Jenkins가 feature MR을 빌드 안 함 +
   GitLab 설정 off). 팀 영향이 커서 그대로 뒀다 — 오너가 §5의 순서대로 결정.
