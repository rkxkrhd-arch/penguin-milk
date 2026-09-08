# SPEC 008 인수인계

작성 2026-09-07 새벽. 이 문서는 담당자가 자리를 비운 사이 다른 팀원이 SPEC 008 마감을
그대로 이어받기 위한 것이다. 상태는 그날그날 바뀌므로, 이어받은 사람은 §3을 먼저 실측으로
갱신한 뒤 §6 순서를 따른다.

관련 문서: `specs/008-platform/tasks.md`(태스크 상태), `spec.md`(요구사항), `adr/0001`(서버
배치, Cushion). 커밋/MR 본문 규칙은 `mr` 스킬, 한국어 문서 문체는 `fluent-korean`.

---

## 1. 현재 한 줄 상태

**NOT COMPLETE.** 알려진 갭의 코드·문서 수정은 전부 끝나 dev 대상 MR 네 건(!197·!198·!199·!200)에
올라가 있으나, 이 글을 쓰는 시점에 아직 dev에 머지되지 않았다. 머지·배포·배포 후 실측이
남았고, 자율로 고칠 수 없는 설계 갭(NF-01 머지 차단 게이트)이 하나 있다.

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
- **MR**: !197 (dev 대상, 미머지). 배포 서버: 아직 없음(머지 후 pm).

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
- **MR**: !198 (dev 대상, 미머지). 배포 서버: 아직 없음(머지 → dev→main → pma 승인 후 pma).

### T057 — pma PostgreSQL 백업

- **한 일**: pma에 scheduler가 없으므로(adr/0001) 호스트 crontab으로 백업한다.
  `deploy/deploy-pma.sh`가 배포 끝에 `03:30 KST` cron 줄을 멱등 등록하고(태그로 기존 줄
  제거 후 재삽입), `COMPOSE_PROJECT_NAME=s15p21e103-pma`·`BACKUP_DIR=<shared>/data/backups`·
  `POSTGRES_DB/USER`(`.env`에서 읽어 리터럴로 박음)를 주고 `current` 심링크 경유로
  `infra/backup/pg_backup.sh`를 부른다. 첫 배포에서 1회 실행해 검증한다. `pg_backup.sh`는
  이미 환경 변수로 파라미터화돼 있어 로직 변경 없음(헤더 주석만 pma 경로 추가).
- **검증 결과**: `bash -n`·`sh -n` 통과. **cron 등록·첫 덤프는 pma 배포 후에 실측해야 한다.**
- **MR**: !199 (dev 대상, `feat-…-pma-final-profile` 위에 스택, 미머지). 배포: 아직 없음.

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
- **MR**: !200 (dev 대상, 미머지). 배포 서버: 없음(문서).

---

## 3. 현재 서버 상태 (2026-09-07 새벽 기준 — 이어받은 사람이 실측으로 갱신할 것)

| 항목 | 값 |
|---|---|
| pm current commit | `a69dfca` |
| pma current commit | `f42b979` (= main HEAD) |
| Jenkins dev 최신 | 마지막 성공 빌드는 `a69dfca` 머지분. 새 dev 머지 없음. |
| Jenkins main 최신 | `f42b979`(main #3, 2026-09-03). 이후 main 머지 없음. |
| dev↔main 차이 | dev가 main보다 151 커밋 앞. |

### pm 컨테이너 (25종 + jenkins)

전부 `Up`. `backend-blue/green`·`frontend`·`kafka`·`postgres`·`redis`·`node-exporter`·
`kafka-exporter`·`postgres-exporter`·`redis-exporter`·`pushgateway` = healthy/장기 가동.
`ai-batch`·`report-generate`·`collector-*`(5종)·`spark-client`·`stream-realtime`·`scheduler`·
`prometheus`·`grafana`·`nginx` = 약 2시간 전 배포로 재생성됨(정상). `stream-realtime`
`RestartCount=0`, `restart=unless-stopped`.
`kafka-init`·`nginx-config-init` = `Exited(0)`(1회용 잡, 정상).
※ pm에 정체 불명 유휴 컨테이너 5개(`affectionate_panini` 등 `Created` 상태) — 008과 무관,
건드리지 않았다.

### pm Prometheus scrape

`backend-pm`(blue/green) UP · `kafka` UP · `node{pm}` UP · `postgres` UP · `redis` UP ·
`pushgateway` UP · `prometheus` UP. **`backend-pma` DOWN**(404 — nginx/pma의
`location = /prometheus`가 dev의 `52366b8`에 있으나 main에는 없다). **`node{pma}` DOWN**
(pma에 node-exporter가 아직 없다 — T048). 둘 다 T048 + dev→main 배포 전까지 정상 상태다.

### pm HDFS / Kafka / PostgreSQL

- HDFS: `Live datanodes (2)`(172.26.6.120, 172.26.7.47), 617.86 GB. `/warehouse` ≈ 5.7 MB
  (007 Phase 0 3일치: `raw/news`·`topics` 2026-08-26~28, 5개국).
- Kafka 오프셋 합: `ingest.news` 44,402 · `ingest.price.kr` 75,168 · `ingest.price.us`
  75,009 · `ingest.fx` 1(일요일이라 고정) · `order.placed` 0(백엔드 발행, 소비 안 함).
  수집기 4종 정상 발행 중.
- PostgreSQL: `topic` 1,291 · `topic_article` 8,632 · `keyword` **6,665** · `financial_snapshot`
  48 · `daily_price` 18,960.
- 새벽 배치 cron: 2026-09-06 실행분이 ③단계 `financial_normalize.py` psycopg로 실패.
  2026-09-07 실행분도 MR !197이 배포되기 전에는 같은 이유로 실패한다.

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

- 컨테이너: core 6종(`pma-backend-blue/green`·`pma-frontend`·`pma-nginx`·`pma-postgres`·
  `pma-redis`) 전부 healthy, 3일 가동. `pma-nginx-config-init` Exited(0).
- 메모리: 3.5 GiB 사용 / 11 GiB 여유 — T048 파이프라인(≈7 GiB 예상) 여유 충분.
- `https://…/health` 200. `https://…/prometheus` 404.
- 호스트 crontab 비어 있음. `~/penguinmilk-deploy/shared/data/` 없음(T048이 만든다).
- `shared/.env`: `KIS_APP_KEY`·`KIS_APP_SECRET`·`KIS_ACCOUNT_NO`·`KOREAEXIM_API_KEY` **빈 값**.
  `KIS_ENV=prod`만 있음.
- ufw active, **9100 허용 규칙 없음**.

---

## 4. 아직 남은 SPEC 008 작업

### T048 — pma 최종 프로파일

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

### T057 — pma PostgreSQL 백업

- **어디까지**: 코드 완료(MR !199), `bash -n`·`sh -n` 통과.
- **왜 아직 `[ ]`**: cron 등록·첫 덤프가 pma 배포 후에만 확인된다.
- **다음 사람이 할 일**: 배포 후 `ssh pma 'crontab -l'`에 `penguinmilk-pma-pg-backup` 줄
  확인 → `ls -la ~/penguinmilk-deploy/shared/data/backups/`에 `pg-penguinmilk-*.dump` 확인 →
  `cat …/backups/pg_backup.log`에서 "완료: NKB · 테이블 N개" 확인.
- **완료 판정**: cron 줄 존재, 덤프 파일 1KB 초과, `pg_restore --list`가 테이블을 읽음
  (pm T035 실측 118 KB·24 테이블과 자릿수 대조).

### FR-018 — pma 백엔드·호스트 지표 원격 scrape

- **어디까지**: nginx/pma `location = /prometheus`는 dev의 `52366b8`에 있음. node-exporter는
  T048로 pma에 올라감. 둘 다 dev→main 머지 + pma 배포가 있어야 반영.
- **왜 아직 `[ ]`(FR-018 완전 충족 아님)**: 현재 pm Prometheus에서 `backend-pma`·`node{pma}`
  DOWN.
- **다음 사람이 할 일**: dev→main 머지 + pma 배포 + pma ufw 9100 허용 후,
  `ssh pm 'curl -s http://localhost:9090/api/v1/targets | grep -A2 backend-pma'`와 `node`
  `instance:pma`가 `"health":"up"`인지.
- **완료 판정**: 두 타깃 모두 UP, Grafana 시스템 대시보드에 pma 호스트 CPU/메모리/디스크
  패널이 값을 표시.

### T050 — 새벽 배치 체인 `pipeline-daily.sh` 관통 1회

- **어디까지**: 개별 단계는 전부 검증됨(①②④⑤는 007 Phase 0, ③은 MR !197 후보 이미지로
  `48 snapshots upserted` 확인). `pipeline-daily.sh` 자체의 한 방 완주는 아직.
- **왜 아직 `[ ]`**: MR !197(psycopg)이 pm에 배포돼야 `spark-client`가 psycopg를 갖는다.
- **다음 사람이 할 일**: MR !197 dev 머지 → pm 자동 배포 완료 확인
  (`ssh pm 'readlink ~/penguinmilk-deploy/current'`가 새 커밋) →
  `ssh pm 'docker exec s15p21e103-spark-client-1 python3 -c "import psycopg; print(psycopg.__version__)"'` →
  `ssh pm 'docker exec s15p21e103-scheduler-1 /opt/scheduler/pipeline-daily.sh 2026-09-07'`
  실행 → `docker exec s15p21e103-scheduler-1 tail -40 /data/pipeline-logs/daily-2026-09-07.log`.
- **완료 판정**: 로그 마지막 줄이 `=== … 완료 · N초 ===`(실패 아님). 각 단계 산출물 실측 —
  HDFS `/warehouse/topics/country=*/date=2026-09-07` `_SUCCESS`, PG `topic`에 2026-09-07
  `occurred_on` 행 증가, PG `financial_snapshot` 48행 유지, Pushgateway
  `pipeline_daily_result 0`.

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

### T060 — AC5 인덱스 개선폭 재측정

- **어디까지**: 전제(`keyword` 85행이라 플래너가 trgm 안 씀)가 해소됨 — 007 Phase 0 관통으로
  `keyword`가 **6,665행**이 됐다(pm PG 실측). 재측정 자체는 안 함.
- **왜 아직 `[ ]`**: `search_index_ab.py --allow-ddl`을 아직 안 돌렸다.
- **다음 사람이 할 일**: `ssh pm` → `infra/nf-tests/` 에서 `search_index_ab.py --allow-ddl`
  실행(DROP INDEX를 쓰므로 반드시 pm에서, pma 금지). `finally`에서 인덱스가 되살아나는지 확인.
- **완료 판정**: 인덱스 있음/없음 p95 차이가 회차 간 편차보다 크고, `pg_trgm`이
  Elasticsearch 대신 쓰인 판단(헌법 V)을 숫자로 뒷받침. `infra/nf-tests/results.md` AC5 갱신.

---

## 5. 내가 직접 하지 않고 남긴 작업 (권한·팀 영향)

### NF-01 강제 게이트 (헌법 IX · FR-016 · T031②) — **가장 큰 남은 blocker**

현재 "NF-01 실패 시 dev 머지 차단"이 강제되지 않는다(§2 T031② 참조). 고치려면 아래 셋을
**이 순서로** 해야 한다. 팀 전체 워크플로에 영향이 크므로 오너/CI 담당이 결정한다.

1. **Jenkins `penguinmilk` 멀티브랜치 설정 변경**(Jenkins 관리자): discovery에
   `Origin Merge Request` 추가(`OriginMergeRequestDiscoveryTrait`, 전략 "Merging the merge
   request with the current target branch revision"), `RegexSCMHeadFilterTrait`를 MR head
   (`MR-*`)도 통과하도록 조정. 이렇게 하면 gitlab-branch-source 플러그인이 MR 파이프라인
   상태를 GitLab commit status로 자동 보고한다. Jenkins 잡 설정은 저장소에 코드로 있지 않다
   (`infra/jenkins/init.groovy.d/`에는 executor 설정만) — **Cushion `runbook/ci-cd-status.md`에
   변경을 기록해야 한다.**
2. **GitLab 프로젝트 설정** `only_allow_merge_if_pipeline_succeeds = true`(Maintainer 이상).
   **1번이 된 다음에** 켠다 — 지금 켜면 파이프라인이 없는 모든 MR이 막혀 전 팀이 멈춘다.
3. **`scripts/ci/detect-changes.sh`**에 `jobs/*) ai=true` 추가(작은 코드 변경, 일반 MR로
   가능). `backend/*`만 `Nf01FxConsistencyIT`를 돌리는 것도 같은 성격의 구멍이나, 산식이
   두 곳(`jobs/`·`backend/`)에 있어 둘 다 항상 돌게 하려면 별도 판단이 필요하다.

### pma `shared/.env` secret 추가 (오너)

`ssh pma`로 `~/penguinmilk-deploy/shared/.env`에 pm에서 다음을 복사(값 노출 주의):
`KIS_APP_KEY`, `KIS_APP_SECRET`, `KIS_ACCOUNT_NO`, `KOREAEXIM_API_KEY`.
없으면 pma `collector-price`(기동 거부)·`collector-fx`·`stream-realtime`이 안 뜨고
`deploy-pma.sh`가 "키 없어 건너뛴다"를 찍는다. 키를 넣고 배포를 다시 돌리면 완성된다.

### pma 방화벽 규칙 (오너/인프라)

`ssh pma 'sudo ufw allow from 172.26.6.120 to any port 9100 proto tcp'`.
pm Prometheus가 pma node-exporter(T048)를 사설망으로 scrape하는 통로. 없으면 FR-018의
`node{pma}` 타깃이 계속 DOWN이다.

### dev→main 머지 + Jenkins main→pma 배포 승인 (오너)

dev MR 네 건을 머지한 뒤 dev→main MR을 만들고 머지, Jenkins `penguinmilk/main` 잡의
`deploy` 스테이지에서 **승인 버튼**을 누른다. main 3회(D1·D5·D7) 원칙의 한 번을 여기 쓴다.

---

## 6. 다음 팀원이 바로 실행할 순서

1. **dev MR 머지** — GitLab에서 `!197` → `!198` → `!199` → `!200` 순으로 Merge.
   (`!199`는 `!198` 위에 스택돼 있어 `!198` 먼저. `!200`은 문서라 아무 때나.)
   확인: `git fetch && git log origin/dev --oneline -6`에 네 커밋이 보이면 성공.
2. **dev CI 확인** — Jenkins `penguinmilk/dev` 최신 빌드가 `SUCCESS`인지.
   `detect changes → build → test → lint → verify → deploy pm` 전 스테이지 초록.
   실패 시: `test`(gradlew check / run-ai-tests.sh)나 `verify`(core 기동) 로그를 본다.
3. **pm 배포 반영 확인** — `ssh -F /c/Users/SSAFY/.ssh/config pm` (또는 각자 SSH 설정) →
   `readlink ~/penguinmilk-deploy/current`가 새 dev 커밋 → `docker exec
   s15p21e103-spark-client-1 python3 -c "import psycopg; print(psycopg.__version__)"`가 `3.3.4`.
4. **T050 관통** — `ssh pm 'docker exec s15p21e103-scheduler-1 /opt/scheduler/pipeline-daily.sh
   2026-09-07'` → `docker exec s15p21e103-scheduler-1 tail -50 /data/pipeline-logs/daily-2026-09-07.log`.
   성공 기준: 마지막 줄 `=== … 완료 · N초 ===`. 실패 시 그 로그의 "실패 · 단계 '…'" 줄이
   어느 단계인지 알려 준다. 이후 산출물 실측(§4 T050 완료 판정).
5. **선행조건 3종 충족** — (a) pma `.env`에 KIS·수출입은행 키(§5), (b) pma ufw 9100(§5),
   (c) dev→main MR 생성·머지 후 Jenkins `main` 빌드 `SUCCESS`.
6. **pma 배포 승인** — Jenkins `penguinmilk/main`의 `deploy` 스테이지 승인. 완료 후
   `ssh pma 'docker ps'`에 kafka·collector-price·collector-fx·stream-realtime·node-exporter
   추가, `readlink ~/penguinmilk-deploy/current`가 새 main 커밋.
   → §4의 T048·T057·FR-018·T031① 검증을 이어서 실측하고, 근거가 충분하면 `tasks.md`를
   `[x]`로 갱신.
7. **NF-01 게이트 결정** — §5의 3단계. 오너/CI 담당과 이번 릴리스에 넣을지 D7 이후로
   미룰지 정한다. 넣기로 하면 Jenkins → GitLab → detect-changes 순서를 지킨다.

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

### 여전히 `[ ]`인 항목 (9개)

| 태스크 | `[ ]`인 이유 |
|---|---|
| T015 | quickstart US1 통합 재실행·실측 미수행 (릴리스 게이트) |
| T027 | quickstart US2 통합 재실행·실측 미수행 (릴리스 게이트) |
| T031 | NF-01 게이트 미강제(§5) + pma green 무중단 리허설 미수행 |
| T036 | quickstart US4 통합 재실행·실측 미수행 (릴리스 게이트) |
| T045 | quickstart US1~US5 통합 재실행 — 위 배포들 완료가 선행 |
| T048 | pma 최종 프로파일 코드는 완료(MR !198), 실기동·메모리 실측 미수행 |
| T050 | `pipeline-daily.sh` 관통 미수행 — MR !197(psycopg) 배포가 선행 |
| T057 | pma 백업 코드는 완료(MR !199), cron 등록·첫 덤프 실측 미수행 |
| T060 | 전제(`keyword` 6,665행) 해소, `search_index_ab.py --allow-ddl` 재측정 미수행 |

### `[x]` 유지가 맞는지 재확인한 항목

- T047(스냅샷 restore 미실행), T041(AC3·AC5 미달), T028b·T029e(TLS 자동 갱신 1회 미관측),
  T053(테스트는 CI에서 돌지만 차단 게이트는 T031로 추적) — 전부 태스크 자체 범위는 충족했고
  잔여가 본문에 명시돼 있어 `[x]` 유지가 맞다. SC-005·SC-006·SC-009 판정에서 별도로 다룬다.

---

## 10. 다음 담당자에게 가장 중요한 3줄

1. SPEC 008은 **NOT COMPLETE**. 코드·문서 수정은 dev MR !197·!198·!199·!200에 다 올라가
   있고 머지만 하면 된다 — 순서는 197→198→199→200.
2. 머지 → dev CI 초록 → **pma `.env`에 KIS·수출입은행 키 넣고 pma ufw 9100 열고** →
   dev→main 머지 → Jenkins pma 배포 승인. 그 다음 T048·T050·T057·FR-018을 실측해 닫는다.
3. **NF-01 "실패 시 머지 차단"이 실제로는 강제되지 않는다**(Jenkins가 MR을 빌드 안 함 +
   GitLab 설정 off). 이건 팀 영향이 커서 그대로 뒀다 — 오너가 §5의 순서대로 결정해야 한다.
