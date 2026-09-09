#!/usr/bin/env sh
# pm(dev) 배포 파이프라인의 상태를 pm 디스크에 두고 읽고 쓴다 (S15P21E103-214).
#
# 왜 파일인가: CI 잡과 CD 잡은 서로 다른 Jenkins 빌드이고 워크스페이스도 다르다. 그런데
# 둘 다 pm의 같은 호스트에서 돌고, `infra/jenkins/compose.yml`이 `${PM_DEPLOY_ROOT}`를
# 컨테이너 안에 같은 절대 경로로 bind mount한다. 그래서 그 아래 파일 하나면 두 잡이 같은
# 값을 본다. Jenkins가 재시작해도, 워크스페이스를 지워도, 잡을 다시 만들어도 남는다.
# DB도 Redis도 별도 서비스도 들이지 않는다 — 이 규모에 필요한 것은 짧은 문자열 세 개뿐이다.
#
# 상태 세 가지
#   latest-success-sha  CI가 통과시킨 가장 최근 dev 커밋. CI가 쓰고 CD가 읽는다.
#   last-handled-sha    CD가 한 사이클을 **끝까지** 끝낸 커밋. 배포에 성공했거나,
#                       core·데이터·관측에 닿지 않는 변경이라 배포할 것이 없다고
#                       판정한 커밋이다. 중복 배포와 배칭 재요청 루프를 이것으로 끊는다.
#
#                       **배포에 실패한 커밋은 여기 적히지 않는다.** 기록하는 자리가
#                       `deploy-pm.sh` 뒤에 오는 스테이지이고, 선언형 파이프라인은 앞
#                       스테이지가 실패하면 뒤를 돌리지 않기 때문이다. 그래서 실패한
#                       커밋은 다음 요청에서 다시 배포 대상이 된다.
#   window-deadline     지금 열려 있는 배칭 창이 끝나는 epoch 초.
#   cycle-running       배포 사이클이 도는 동안에만 존재한다. 이것이 있는 동안에는
#                       창을 열지 않는다 — 이유는 open-window 주석에 있다.
#
# `last deployed`는 새로 만들지 않는다. `deploy-pm.sh`의 마지막 줄이 옮기는
# `$PM_DEPLOY_ROOT/current` 심링크가 이미 그 값이고, 그 줄은 `set -euo pipefail` 아래
# 맨 끝에 있으므로 **배포가 끝까지 성공했을 때만** 갱신된다. 같은 뜻의 파일을 하나 더
# 만들면 둘이 어긋나는 날이 온다.
#
# 왜 last-handled와 last-deployed를 나누는가: 문서만 바뀐 사이클은 배포할 것이 없어
# `deploy-pm.sh`를 부르지 않는다. 그때 handled만 전진시키고 deployed는 그대로 둔다.
# handled를 전진시키지 않으면 "아직 처리 안 된 커밋이 있다"가 영원히 참이라 5분마다
# 빈 배포 사이클이 돈다. 반대로 deployed를 전진시키면 다음 배포의 변경 범위 기준이
# 실제로 배포된 적 없는 커밋이 되어 그 사이의 변경을 통째로 놓친다.
set -eu

DEPLOY_ROOT="${PM_DEPLOY_ROOT:-/home/ubuntu/penguinmilk-deploy}"
STATE_DIR="$DEPLOY_ROOT/shared/cd"
LATEST_FILE="$STATE_DIR/latest-success-sha"
HANDLED_FILE="$STATE_DIR/last-handled-sha"
DEADLINE_FILE="$STATE_DIR/window-deadline"
BUSY_FILE="$STATE_DIR/cycle-running"

# 첫 요청부터 이만큼 기다린 뒤 그 시점의 최신 성공 커밋 하나를 배포한다. 뒤이어 들어오는
# 요청은 이 시각을 미루지 못한다(trailing debounce가 아니다 — 그러면 머지가 이어지는
# 동안 배포가 영영 시작되지 않는다).
WINDOW_SECONDS="${CD_WINDOW_SECONDS:-300}"

usage() {
  cat >&2 <<'EOF'
사용법: cd-state.sh <명령> [인자]

  record-success <sha>   CI 성공 커밋을 기록한다
  latest-success         기록된 CI 성공 커밋을 출력한다 (없으면 빈 줄)
  last-handled           CD가 마지막으로 처리한 커밋을 출력한다 (없으면 current 심링크)
  last-deployed          마지막으로 배포에 성공한 커밋을 출력한다 (current 심링크)
  mark-handled <sha>     한 사이클을 끝까지 끝낸 커밋을 기록한다 (배포 실패에는 부르지 않는다)
  pending                처리할 커밋이 있으면 그 sha를 출력하고 0, 없으면 1을 반환한다
  open-window            배칭 창을 열고 남은 초를 출력한다 (열려 있으면 연장하지 않는다)
  window-remaining       열려 있는 창의 남은 초를 출력한다 (없으면 0)
  close-window           배칭 창을 닫는다
  begin-cycle            배포 사이클 시작을 표시한다 (그동안 창이 열리지 않는다)
  end-cycle              배포 사이클 종료를 표시한다
EOF
  exit 2
}

is_sha() {
  case "${1:-}" in
    '' | *[!0-9a-fA-F]*) return 1 ;;
  esac
  [ "${#1}" -ge 7 ]
}

# 같은 순간에 CD가 읽어도 반쪽짜리 값을 보지 않도록 임시 파일에 쓰고 rename한다.
# rename은 같은 파일시스템 안에서 원자적이다.
write_atomic() {
  _file="$1"
  _value="$2"
  mkdir -p "$STATE_DIR"
  _tmp="$_file.tmp.$$"
  printf '%s\n' "$_value" > "$_tmp"
  mv "$_tmp" "$_file"
}

read_or_empty() {
  [ -f "$1" ] || return 0
  head -n 1 "$1" | tr -d '[:space:]'
}

last_deployed() {
  _link="$DEPLOY_ROOT/current"
  [ -L "$_link" ] || return 0
  _target="$(readlink "$_link" 2>/dev/null || true)"
  [ -n "$_target" ] || return 0
  _sha="$(basename "$_target")"
  is_sha "$_sha" || return 0
  printf '%s\n' "$_sha"
}

last_handled() {
  _sha="$(read_or_empty "$HANDLED_FILE")"
  if [ -n "$_sha" ]; then
    printf '%s\n' "$_sha"
    return 0
  fi
  # 이 체계를 처음 도입한 뒤 첫 사이클에는 파일이 없다. 그때는 이미 서버에 올라가 있는
  # 릴리스를 기준으로 삼는다 — 그러지 않으면 첫 CD가 "처리한 적 없음"으로 보고 이미
  # 배포된 커밋을 한 번 더 배포한다.
  last_deployed
}

command="${1:-}"
[ -n "$command" ] || usage
shift || true

case "$command" in
  record-success)
    sha="${1:-}"
    if ! is_sha "$sha"; then
      echo "cd-state: 잘못된 commit SHA: '${sha}'" >&2
      exit 1
    fi
    write_atomic "$LATEST_FILE" "$sha"
    echo "cd-state: CI 성공 기록 $sha" >&2
    ;;

  latest-success)
    read_or_empty "$LATEST_FILE"
    ;;

  last-handled)
    last_handled
    ;;

  last-deployed)
    last_deployed
    ;;

  mark-handled)
    sha="${1:-}"
    if ! is_sha "$sha"; then
      echo "cd-state: 잘못된 commit SHA: '${sha}'" >&2
      exit 1
    fi
    write_atomic "$HANDLED_FILE" "$sha"
    echo "cd-state: 사이클 완료 기록 $sha" >&2
    ;;

  pending)
    latest="$(read_or_empty "$LATEST_FILE")"
    [ -n "$latest" ] || exit 1
    handled="$(last_handled)"
    [ "$latest" != "$handled" ] || exit 1
    printf '%s\n' "$latest"
    ;;

  open-window)
    now="$(date +%s)"

    # **배포가 도는 동안에는 창을 열지 않는다.**
    #
    # 이 두 줄이 없으면 배포 중에 들어온 성공들이 배포가 끝나기 전에 만료되는 창을
    # 만들고, 배포가 끝나는 순간 그 만료된 창이 곧바로 다음 배포를 부른다. 그러면
    # 배포 완료 시점부터 창을 다시 세라는 규칙이 무력해지고 배포가 한 번 더 나간다.
    # 2026-09-10 시뮬레이션에서 실제로 그렇게 됐다 — A 배포(2.1~6.1초) 중에 B·C·D가
    # 들어오자 6.1초에 D가 곧바로 배포되고 E가 또 배포되어, 기대한 두 번(A·E) 대신
    # 세 번(A·D·E)이 나갔다.
    #
    # 창을 열지 않으면 배포 중의 성공들은 대기 상태로만 남고, 사이클이 끝날 때
    # `Jenkinsfile.deploy`의 post가 그 시점부터 새 창을 연다. 그것이 요구된 동작이다.
    # 여기서 돌려주는 값은 호출자가 큐에 넣을 때 쓰는 대기 시간일 뿐이고, 그 항목이
    # 너무 일찍 깨어나면 CD가 `window-remaining`을 보고 다시 큐에 넣는다.
    if [ -e "$BUSY_FILE" ]; then
      printf '%s\n' "$WINDOW_SECONDS"
      exit 0
    fi

    # **파일이 있으면 손대지 않는다. 만기가 지났어도 마찬가지다.**
    #
    # 이 파일의 존재가 "배포 사이클이 하나 예약되어 있다"는 뜻이고, 지우는 것은
    # `close-window`(그 사이클을 실제로 소비하는 CD)뿐이다. 만기가 지났다는 이유로
    # 새로 열면 창이 계속 뒤로 밀린다 — 만기 시각에 CD가 곧바로 뜨지 못하는 일이
    # 흔하기 때문이다. executor가 하나뿐이라 6~10분짜리 CI가 물고 있으면 CD는 큐에서
    # 기다린다. 그동안 들어온 성공이 창을 다시 열면 그때마다 5분이 더 붙는다.
    #
    # 2026-09-10 시뮬레이션에서 실제로 그렇게 됐다. 창 2초로 줄여 0.4초마다 성공을
    # 넣었더니 만기 직후의 성공이 창을 다시 열어 첫 배포가 2.0초가 아니라 3.1초에
    # 시작했다. 실제 값(300초)에서는 밀리는 폭이 그만큼 커진다.
    #
    # 만기가 지났으면 0을 돌려준다. 호출자는 대기 없이 큐에 넣고, CD가 executor를
    # 잡는 즉시 그 사이클을 소비한다.
    if [ -f "$DEADLINE_FILE" ]; then
      deadline="$(read_or_empty "$DEADLINE_FILE")"
      case "$deadline" in
        '' | *[!0-9]*) deadline='' ;;
      esac
      if [ -n "$deadline" ] && [ "$deadline" -gt "$now" ]; then
        printf '%s\n' "$((deadline - now))"
      else
        printf '0\n'
      fi
      exit 0
    fi

    write_atomic "$DEADLINE_FILE" "$((now + WINDOW_SECONDS))"
    printf '%s\n' "$WINDOW_SECONDS"
    ;;

  window-remaining)
    now="$(date +%s)"
    deadline="$(read_or_empty "$DEADLINE_FILE")"
    case "$deadline" in
      '' | *[!0-9]*) deadline='' ;;
    esac
    if [ -n "$deadline" ] && [ "$deadline" -gt "$now" ]; then
      printf '%s\n' "$((deadline - now))"
    else
      printf '0\n'
    fi
    ;;

  close-window)
    rm -f "$DEADLINE_FILE"
    ;;

  begin-cycle)
    mkdir -p "$STATE_DIR"
    : > "$BUSY_FILE"
    ;;

  end-cycle)
    # 사이클이 어떻게 끝나든(성공·실패·중단) 반드시 지운다. 남아 있어도 다음 CI 성공이
    # 큐 항목을 만들고 그 실행이 이 파일을 다시 지우므로 영구히 막히지는 않지만,
    # 그 한 사이클은 배칭 없이 지나간다.
    rm -f "$BUSY_FILE"
    ;;

  *)
    usage
    ;;
esac
