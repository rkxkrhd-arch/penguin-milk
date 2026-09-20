#!/usr/bin/env sh
# Jenkins Multibranch 빌드에서 이번 커밋이 건드린 실행 영역을 계산한다.
# stdout은 Jenkins가 읽을 KEY=VALUE만 사용하고, 사람이 볼 변경 목록은 stderr로 보낸다.
set -eu

base="${1:-}"

if [ -z "$base" ] && [ -n "${CHANGE_TARGET:-}" ]; then
  if git show-ref --verify --quiet "refs/remotes/origin/$CHANGE_TARGET"; then
    base="$(git merge-base HEAD "origin/$CHANGE_TARGET")"
  fi
fi

if [ -z "$base" ] && [ -n "${GIT_PREVIOUS_SUCCESSFUL_COMMIT:-}" ]; then
  if git cat-file -e "${GIT_PREVIOUS_SUCCESSFUL_COMMIT}^{commit}" 2>/dev/null; then
    base="$GIT_PREVIOUS_SUCCESSFUL_COMMIT"
  fi
fi

if [ -z "$base" ] && [ -n "${BRANCH_NAME:-}" ] \
    && [ "$BRANCH_NAME" != dev ] && [ "$BRANCH_NAME" != main ]; then
  if git show-ref --verify --quiet refs/remotes/origin/dev; then
    base="$(git merge-base HEAD origin/dev)"
  fi
fi

# Jenkins SCM 자격 증명은 checkout 단계에만 제공될 수 있으므로 여기서는 추가 fetch를
# 하지 않는다. 이전 성공 커밋이나 대상 브랜치 참조가 없으면 전체를 검사한다. 실패한
# 첫 빌드 뒤에도 일부 파일만 우연히 통과하지 않게 BUILD_NUMBER/HEAD^는 기준으로 쓰지 않는다.

# ⚠️ `-c core.quotePath=false`가 규칙의 일부다. git은 기본값에서 **비ASCII 이름을 큰따옴표로
# 감싸고 바이트를 8진 이스케이프로 바꿔** 내놓는다. 그러면 아래 `case`의 `backend/*`가
# 앞의 따옴표 때문에 맞지 않아 그 파일이 **어느 영역에도 안 걸린다.**
#
# 이 저장소는 마이그레이션 이름을 한국어로 짓는 것이 관례다(`V2__닉네임에_…`·`V3__주문에_…`).
# 그래서 마이그레이션만 담은 커밋은 `BACKEND_CHANGED=false`로 판정되고, `deploy-pm.sh`가
# blue-green 전환을 건너뛰어 **Flyway가 돌지 않는다. 마이그레이션이 조용히 적용되지 않는다.**
# 2026-09-14 `V4__매크로_일별_표에_지수_자리를_만든다.sql`이 실제로 그렇게 배포에서 빠졌다.
if [ -n "$base" ]; then
  changed_files="$(git -c core.quotePath=false diff --name-only "$base" HEAD)"
  echo "변경 기준: $base..HEAD" >&2
else
  changed_files="$(git -c core.quotePath=false ls-files)"
  echo "이전 성공 커밋 없음: 전체 영역을 검사" >&2
fi

echo "$changed_files" >&2

backend=false
frontend=false
ai=false
data=false
platform=false
observability=false

# 프론트엔드 하위 판정 (S15P21E103-229). `frontend/` 접두사 하나로만 갈랐을 때는
# favicon 한 개를 바꾼 커밋도 vitest 76파일을 전부 돌렸다 — dev #96이 파일 두 개로
# 474초를 썼고, 그중 단언을 실제로 실행한 시간은 49.65초였다. 세 갈래로 나눈다:
#   fe_static  정적 자산만 바뀌었다     → build만 한다
#   fe_code    src 아래 소스가 바뀌었다 → 임포트 그래프로 고른 테스트만 돌린다
#   fe_full    의존성·설정·공용 진입점  → 전체를 돌린다
# 한 커밋에서 셋이 동시에 켜질 수 있고, 그때는 넓은 쪽이 이긴다(full > related > none).
fe_static=false
fe_code=false
fe_full=false
# `fe_code`로 잡힌 경로를 줄 단위로 모은다. 아래에서 삭제된 파일을 걸러 낸 뒤
# `vitest related`의 인자 목록으로 넘긴다.
fe_related=''

while IFS= read -r path; do
  [ -n "$path" ] || continue
  case "$path" in
    backend/*|seed/*)
      backend=true
      ;;
    # ⚠️ 아래 다섯 분기는 **순서가 규칙의 일부다.** `case`의 `*`는 `/`도 삼키므로
    # `frontend/*`를 위로 올리면 그 아래 전부를 가로챈다. 좁은 것부터 적는다.
    #
    # 문서는 런타임에 들어가지 않으므로 **어떤 플래그도 켜지 않는다.**
    # `frontend/AGENTS.md`는 29KB이고 자주 고쳐지는데, 종전에는 그 한 줄이
    # build·vitest·eslint·core 기동검사를 전부 끌고 갔다(최근 11건 중 5건에 포함).
    frontend/*.md)
      ;;
    # 정적 자산. `pnpm build`만 남기고 테스트와 기동검사를 뺀다 — 이 둘은 자산에
    # 대해 아무것도 보장하지 못한다. `frontend/Dockerfile`이 그 사실을 적어 두었다:
    # standalone이 `public/`을 빼먹으면 자산이 404인데 "빌드도 헬스체크도 통과한다".
    # build를 남기는 이유는 `src/app/favicon.ico`가 App Router 규약 파일이라
    # `next build`가 처리하기 때문이다.
    frontend/public/*|frontend/src/app/favicon.ico|frontend/src/app/icon.*|frontend/src/app/apple-icon.*|frontend/src/app/opengraph-image.*|frontend/src/app/twitter-image.*)
      frontend=true
      fe_static=true
      ;;
    # 전체 테스트를 부르는 파일들. 임포트 그래프로는 영향 범위를 잡을 수 없거나,
    # 잡아도 믿을 수 없는 것들이다.
    #   의존성·빌드·해석 설정 → 그래프 자체가 바뀐다
    #   테스트 설정           → 무엇이 테스트인지가 바뀐다
    #   src/api/client.ts     → 쿠키·CSRF·401 처리의 유일한 통로다. eslint.config.mjs가
    #                           다른 HTTP 라이브러리를 금지하며 이 파일을 지정한다
    #   src/api/schema.d.ts   → openapi 계약 생성물이다. 바뀌었다면 API가 바뀐 것이다
    #   src/lib/fx.ts         → 헌법 III 환율 단일 통과. 원칙 IX가 NF-01 실패를
    #                           머지 차단으로 정한다
    #   src/lib/{session,auth,queryClient}.ts → 인증과 서버 상태 캐시의 뿌리다
    # 아래 여섯 묶음은 전체 테스트를 부른다. 임포트 그래프로 영향 범위를 잡을 수
    # 없거나, 잡아도 믿을 수 없는 것들이다. 한 줄에 이어 쓰지 않고 묶음마다
    # 분기를 두는 이유는 두 가지다: `case`의 패턴 목록은 `|` 뒤에 줄바꿈을
    # 허용하지 않고, 백슬래시 이어쓰기는 CRLF 체크아웃에서 깨진다.
    # 의존성. 그래프 자체가 바뀌므로 임포트 추적이 의미를 잃는다.
    frontend/package.json|frontend/pnpm-lock.yaml|frontend/pnpm-workspace.yaml)
      frontend=true
      fe_full=true
      ;;
    # 빌드와 모듈 해석 설정. `@/*` 별칭과 번들 대상이 여기서 정해진다.
    frontend/tsconfig.json|frontend/next.config.ts|frontend/next-env.d.ts|frontend/postcss.config.mjs)
      frontend=true
      fe_full=true
      ;;
    # lint와 테스트 설정. 무엇이 테스트이고 무엇이 위반인지가 바뀐다.
    frontend/eslint.config.mjs|frontend/vitest.config.mts|frontend/vitest.setup.ts)
      frontend=true
      fe_full=true
      ;;
    # 런타임 이미지. standalone 산출물의 구성이 바뀐다.
    frontend/Dockerfile|frontend/.dockerignore)
      frontend=true
      fe_full=true
      ;;
    # API 공용 진입점. `client.ts`는 쿠키·CSRF·401 처리의 유일한 통로이고
    # (`eslint.config.mjs`가 다른 HTTP 라이브러리를 금지하며 지정한다),
    # `schema.d.ts`는 openapi 계약 생성물이라 바뀌었다면 API가 바뀐 것이다.
    frontend/src/api/client.ts|frontend/src/api/schema.d.ts)
      frontend=true
      fe_full=true
      ;;
    # 돈·인증·서버 상태 캐시의 뿌리. `fx.ts`는 헌법 III의 환율 단일 통과에
    # 닿으며, 원칙 IX가 NF-01 실패를 머지 차단으로 정한다.
    frontend/src/lib/fx.ts|frontend/src/lib/session.ts|frontend/src/lib/auth.ts|frontend/src/lib/queryClient.ts)
      frontend=true
      fe_full=true
      ;;
    # 평범한 소스. 여기만 `vitest related`로 고른다.
    frontend/src/*)
      frontend=true
      fe_code=true
      fe_related="${fe_related}${path}
"
      ;;
    # src 밖에 남은 나머지(예: `frontend/.gitignore`). 무엇인지 모르는 파일은
    # 그래프로 추적할 수 없으므로 전체를 돌리는 쪽으로 기운다.
    frontend/*)
      frontend=true
      fe_full=true
      ;;
    ai/*)
      ai=true
      ;;
    jobs/*|pipeline/*)
      data=true
      ;;
    infra/scheduler/*)
      ai=true
      ;;
    # 상시 스트림 드라이버의 이미지·제출 스크립트(008 T054). jobs/와 같은 편에 둔다 —
    # 이 디렉터리만 바뀐 커밋에서 아무 플래그도 켜지지 않으면 배포 스테이지가 돌지 않아
    # 새 이미지가 서버에 영영 가지 않는다.
    infra/stream-realtime/*)
      data=true
      ;;
    # spark-client 자체 빌드(008 T050 — psycopg 추가). 위 stream-realtime과 같은 이유로
    # data에 건다 — 이 디렉터리만 바뀐 커밋도 배포가 --build로 새 이미지를 만들어야 한다.
    infra/spark-client/*)
      data=true
      ;;
    docker-compose.yml|nginx/*|deploy/*)
      platform=true
      ;;
    # Prometheus scrape 설정과 Grafana 프로비저닝·대시보드. 컨테이너가 릴리스
    # 디렉터리에서 이 파일들을 그대로 마운트하므로(`./infra/prometheus/prometheus.yml`,
    # `./infra/grafana/{provisioning,dashboards}`), 릴리스가 새로 깔리지 않으면 고친
    # 내용이 서버에 반영되지 않는다. 위 stream-realtime·spark-client와 같은 이유로
    # 플래그를 하나 켜 둔다 — 이 디렉터리만 바뀐 커밋에서 아무 플래그도 켜지지 않으면
    # `deploy pm`·`deploy`가 `APP_CHANGED` 조건에서 걸러져 배포가 아예 돌지 않는다.
    # 2026-09-08에 대시보드 패널 6개를 추가한 커밋이 실제로 그 상태였다.
    #
    # platform에 얹지 않는 이유: platform은 아래에서 backend·frontend·data까지
    # 켜서 core 전체 재배포와 nginx force-recreate를 부른다. 대시보드 JSON 한 줄이
    # 블루/그린 재생성까지 끌고 갈 이유가 없다. 관측 컨테이너는 deploy-pm.sh의
    # 상시 `up -d` 루프가 플래그와 무관하게 챙기므로, 배포가 돌기만 하면 된다.
    #
    # 아래 세 경로도 같은 성질이라 같은 자리에 둔다(S15P21E103-192). 릴리스
    # 디렉터리에서 마운트되고, 그 컨테이너는 위 상주 루프가 챙긴다. 즉 필요한 것은
    # "배포가 돌게 만드는 것" 하나뿐이다:
    #   infra/backup/*  → scheduler가 `./infra/backup:/opt/backup:ro`로 마운트한다
    #                     (docker-compose.yml). pma에서는 호스트 crontab이
    #                     `$DEPLOY_ROOT/current/infra/backup/pg_backup.sh`를 부르므로
    #                     (deploy-pma.sh) current 심링크가 옮겨져야 새 스크립트가 돈다.
    #   infra/loki/*    → loki가 `./infra/loki/loki.yml`을 마운트한다. 보존 기간이
    #                     이 파일에 있다.
    #   infra/alloy/*   → alloy가 `./infra/alloy/config.alloy`를 마운트한다. pm과 pma
    #                     양쪽에 뜬다(deploy-pma.sh도 alloy를 올린다).
    # 마운트 원본은 릴리스마다 절대 경로가 달라지므로 `up -d`가 컨테이너를 다시 만든다.
    #
    # infra/backup은 관측이 아니지만 ai에 얹지 않는다. ai는 build 스테이지에서 ai/
    # 이미지 7종을 짓고 파이썬 테스트까지 돌린다 — 2026-09-09 실측으로 이미지 빌드만
    # 296초였다. 백업 셸 스크립트 한 줄이 그것을 끌고 갈 이유가 없다.
    infra/prometheus/*|infra/grafana/*|infra/loki/*|infra/alloy/*|infra/backup/*)
      observability=true
      ;;
  esac
done <<EOF
$changed_files
EOF

# Compose/Nginx/배포 계약 변경은 core 전체와 데이터 컨테이너 정의에 영향을 줄 수 있다.
if [ "$platform" = true ]; then
  backend=true
  frontend=true
  data=true
  if [ -d ai/docker ]; then
    ai=true
  fi
fi

app=false
if [ "$backend" = true ] || [ "$frontend" = true ] || [ "$ai" = true ] || [ "$data" = true ] \
    || [ "$observability" = true ]; then
  app=true
fi

# CI의 core 기동 검사(`Jenkinsfile`의 `verify`)를 돌릴지 가른다(S15P21E103-214).
#
# 그 스테이지가 띄우는 것은 `core` 프로파일 여섯 종이다 — postgres · redis ·
# backend-blue · backend-green · frontend · nginx. ai와 data와 관측 컨테이너는
# `data`·`full` 프로파일에만 있어 core를 띄우고 /health를 받는 검사에 관여하지 않는다.
# 그래서 그 셋만 바뀐 커밋과 문서만 바뀐 커밋에서는 검사를 돌리지 않는다.
#
# `seed/*`가 backend에 걸려 있는 것이 여기서 중요하다. `docker-compose.yml`의 기본
# `SPRING_PROFILES_ACTIVE`가 `core,seed`라 CI가 띄우는 백엔드는 Flyway로 `seed/R__*`를
# 적용한다. seed가 깨지면 CI의 백엔드가 뜨지 못하므로 검사 대상이 맞다.
#
# platform은 위에서 backend와 frontend를 이미 켜므로 사실상 중복이지만, 그 확장 규칙이
# 나중에 바뀌어도 compose·nginx·배포 계약 변경이 검사를 건너뛰지 않도록 함께 적어 둔다.
core=false
if [ "$backend" = true ] || [ "$frontend" = true ] || [ "$platform" = true ]; then
  core=true
fi

# 프론트엔드 테스트 범위 (S15P21E103-229). `Jenkinsfile`의 test 스테이지가 이 값으로
# 갈린다 — `none`은 vitest와 eslint를 건너뛰고, `related`는 고른 것만, `full`은 전부 돈다.
#
# **삭제된 파일은 목록에서 뺀다.** 없는 경로를 `vitest related`에 넘기면 그 인자가
# 아무것도 고르지 못하는데, `related` 하위 명령은 `passWithNoTests`를 기본으로 켜므로
# 0개가 선택되어도 초록으로 끝난다. 조용히 넘어가는 경로를 만들지 않는다.
fe_related_file="${FRONTEND_RELATED_OUT:-.ci-frontend-related}"
: > "$fe_related_file"
fe_related_count=0
if [ "$fe_code" = true ]; then
  while IFS= read -r fe_path; do
    [ -n "$fe_path" ] || continue
    [ -f "$fe_path" ] || continue
    # `Jenkinsfile`이 `dir('frontend')` 안에서 vitest를 돌리므로 그 기준으로 적는다.
    printf '%s\n' "${fe_path#frontend/}" >> "$fe_related_file"
    fe_related_count=$((fe_related_count + 1))
  done <<INNER
$fe_related
INNER
fi

frontend_test_scope=none
if [ "$fe_full" = true ]; then
  frontend_test_scope=full
elif [ "$fe_code" = true ]; then
  if [ "$fe_related_count" -gt 0 ]; then
    frontend_test_scope=related
  else
    # src 변경이 전부 삭제였다. 무엇이 깨졌는지 그래프로 알 수 없으므로 전체를 돈다.
    frontend_test_scope=full
  fi
fi

# platform 확장으로 frontend가 켜진 경우에는 바뀐 파일이 프론트엔드 밖에 있어
# 임포트 그래프로 고를 수 없다. compose·nginx·배포 계약은 core 전체에 영향을 준다.
if [ "$platform" = true ]; then
  frontend_test_scope=full
fi

# 기준 커밋을 못 찾아 전체를 검사하는 경로다. 위 `git ls-files` 분기와 짝을 맞춘다 —
# 이 스크립트는 판정할 수 없을 때 항상 넓은 쪽으로 기운다.
if [ -z "$base" ]; then
  frontend_test_scope=full
fi

if [ "$frontend_test_scope" != related ]; then
  : > "$fe_related_file"
  fe_related_count=0
fi

echo "프론트엔드 테스트 범위: $frontend_test_scope (관련 파일 ${fe_related_count}개)" >&2

cat <<EOF
BACKEND_CHANGED=$backend
FRONTEND_CHANGED=$frontend
AI_CHANGED=$ai
DATA_CHANGED=$data
PLATFORM_CHANGED=$platform
OBSERVABILITY_CHANGED=$observability
APP_CHANGED=$app
CORE_CHANGED=$core
FRONTEND_TEST_SCOPE=$frontend_test_scope
FRONTEND_RELATED_COUNT=$fe_related_count
EOF
