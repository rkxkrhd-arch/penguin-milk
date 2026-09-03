# Quickstart: 008-platform 검증

spec.md의 Independent Test를 실행 가능한 절차로 옮긴 것. 상세 계약은 `contracts/`, 자원 목록은 `data-model.md` 참고.

## US1 — core만으로 프론트/백엔드 개발 (FR-001, FR-002, SC-001)

```bash
git clone <repo> && cd penguinmilk
cp .env.example .env        # 값 없이 기본값으로도 기동 확인용 (실제 키 없이)
time docker compose --profile core up -d
docker compose --profile core ps    # 전부 Healthy/Started, 5개 서비스 (postgres·redis·backend-blue/green·frontend·nginx)
curl -f http://localhost/health     # 200
docker stats --no-stream            # 합계 약 3GB 이하
```

**기대 결과**: 이미지 다운로드 제외 5분 이내 전부 기동, `/health` 200, 목 데이터로 화면 진입 가능(FR-005).

## US2 — data 프로파일로 파이프라인 (FR-006, FR-011)

```bash
docker compose --profile data up -d
docker exec <kafka-container> kafka-topics.sh --bootstrap-server localhost:9092 --list
# ingest.news · ingest.price.us · ingest.price.kr · ingest.fx · order.placed 5개 확인

for c in backend ai-batch frontend; do
  docker compose exec $c env | grep ANTHROPIC_API_KEY && echo "FAIL: 키 유출 — $c" || echo "OK: $c에 키 없음"
done
docker compose exec report-generate env | grep ANTHROPIC_API_KEY   # 존재해야 함
```

**기대 결과**: 5개 Kafka 채널 존재, `ANTHROPIC_API_KEY`는 `report-generate`에만.

## US3 — 배포 무중단·검사 자동 (FR-014, FR-016, SC-002, SC-003)

1. NF-01(환율 일관성) 테스트를 고의로 깨는 커밋을 `dev` 대상 MR로 올린다 → Jenkins `test` 스테이지 실패 → 머지 버튼 비활성 확인.
2. `dev`에 정상 머지 → Jenkins `verify`(`core:boot-check`) 자동 실행 → `deploy pm`이 이어서 pm에 배포 → `https://j15e103.p.ssafy.io/health` 200, 빌드 로그에 `전환 완료: 활성 backend-<색>`과 `pm 배포 완료: <sha>` 확인. (2026-09-02 dev #60에서 통과)
3. `dev`→`main` MR 머지 → Jenkins가 `main` 잡을 만들고 `deploy` 스테이지에서 승인 대기 → **배포** 클릭 → pma에 릴리스 전송·기동 → `https://j15e103a.p.ssafy.io/health` 200, 화면 진입, 구글 로그인 1회.
4. 두 번째 `main` 배포에서 green에 새 버전 → `/health` 통과 확인 후 전환 → 전환 중 500회 요청에 5xx 0건(부하 스크립트로 측정, T038).

## US4 — 대시보드·백업 (FR-018~020, SC-008, SC-006)

`full`은 `pm`에서만 띄운다(Clarifications 2026-09-02). pma 백엔드 지표가 pm Grafana의 서비스·통화 대시보드에 서버 라벨로 보이는지도 확인한다.

```bash
docker compose --profile full up -d
# Grafana(http://localhost:3001)에서 대시보드 4장(시스템/파이프라인/데이터 품질/서비스·통화) 패널 확인
docker compose exec postgres pg_dump -U $POSTGRES_USER $POSTGRES_DB > backup_test.sql
grep -c "topic" backup_test.sql   # 토픽(레포트 포함) 덤프에 포함 확인
redis-cli CONFIG GET maxmemory-policy   # noeviction 확인
```

## US5 — 비기능 시나리오 6종 (FR-022, SC-009)

`full` 환경에서 시나리오별 스크립트(002-이후 스토리에서 구체화)를 실행해 목표 대비 실측값을 `arch/infra.md §10`·§11 형식의 표로 기록한다. 이 문서는 실행 절차만 정의하고, 실제 측정 스크립트는 tasks 단계에서 작성한다.

## 사전 조건

- Docker Desktop 실행 중, `docker compose` v2 이상.
- `.env.example`을 `.env`로 복사(값 없어도 core는 뜬다 — 키 필요한 컨테이너만 실패 안내, FR-005 Edge Case).
- US3는 `pm`의 Jenkins(`https://j15e103.p.ssafy.io/jenkins/`)에서 검증한다(research.md R4). `main` 잡은 main에 Jenkinsfile이 있어야 생긴다.
- pma 첫 배포 전제: Docker·배포 루트·`shared/.env`·배포키·ufw 80/443·Google redirect URI(전부 2026-09-02 완료), Jenkins Credentials 4개(완료). TLS는 첫 core 기동 뒤 발급.
