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

if [ -n "$base" ]; then
  changed_files="$(git diff --name-only "$base" HEAD)"
  echo "변경 기준: $base..HEAD" >&2
else
  changed_files="$(git ls-files)"
  echo "이전 성공 커밋 없음: 전체 영역을 검사" >&2
fi

echo "$changed_files" >&2

backend=false
frontend=false
ai=false
data=false
platform=false
observability=false

while IFS= read -r path; do
  [ -n "$path" ] || continue
  case "$path" in
    backend/*|seed/*)
      backend=true
      ;;
    frontend/*)
      frontend=true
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

cat <<EOF
BACKEND_CHANGED=$backend
FRONTEND_CHANGED=$frontend
AI_CHANGED=$ai
DATA_CHANGED=$data
PLATFORM_CHANGED=$platform
OBSERVABILITY_CHANGED=$observability
APP_CHANGED=$app
CORE_CHANGED=$core
EOF
