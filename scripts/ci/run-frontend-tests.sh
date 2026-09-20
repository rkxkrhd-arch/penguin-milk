#!/usr/bin/env sh
# S15P21E103-229 — 변경 범위에 맞는 프론트엔드 검증만 실행한다.
#
# 범위는 `scripts/ci/detect-changes.sh`가 `FRONTEND_TEST_SCOPE`로 정하고, 이 스크립트는
# 그 판정을 실행으로 옮기기만 한다. 판정을 두 곳에 두지 않는다.
#
#   none     정적 자산이나 문서만 바뀌었다. vitest와 eslint를 돌리지 않는다.
#   related  src 아래 소스가 바뀌었다. 임포트 그래프로 고른 테스트만 돌린다.
#   full     의존성·설정·공용 진입점이 바뀌었거나 main 브랜치다. 전부 돌린다.
#
# 왜 `--run`을 명시하는가: `vitest related`는 `run` 하위 명령과 달리 실행 모드를
# 함의하지 않는다(vitest 4.1.11 `parseCLI`는 `arrayArgs[2] === "run"`일 때만
# `options.run`을 켠다). 빼면 비대화형 판정에 따라 watch 모드로 들어가 빌드가 매달린다.
#
# 왜 선택 결과를 세어서 알리는가: `related` 하위 명령은 `passWithNoTests`를 **기본으로
# 켠다**(같은 함수의 `argv.passWithNoTests ??= true`). 그래서 고른 것이 0개여도 초록으로
# 끝난다. 그 자체는 틀린 동작이 아니다 — 그 파일을 덮는 테스트가 정말로 없다는 뜻이고,
# 전체를 돌려도 결과는 같다. 다만 **조용히 넘어가면 사람이 그 사실을 알 수 없으므로**
# 로그에 남긴다. 실패시키지는 않는다.
set -eu

scope="${1:?사용법: run-frontend-tests.sh <none|related|full> [관련파일목록]}"
related_file="${2:-.ci-frontend-related}"

# 아래에서 `cd frontend`를 한 뒤에 목록을 읽으므로 지금 절대 경로로 굳혀 둔다.
# 상대 경로에 `../`를 붙이는 방식은 인자로 절대 경로가 들어오는 순간 깨진다.
case "$related_file" in
  /*) related_abs="$related_file" ;;
  *)  related_abs="$(pwd)/$related_file" ;;
esac

case "$scope" in
  none)
    echo "프론트엔드: 정적 자산·문서만 변경 — vitest와 eslint를 생략한다."
    echo "  정적 자산은 이 둘로 검증되지 않는다. 이미지 빌드와 기동검사는 verify가 맡는다."
    exit 0
    ;;
  full)
    echo "프론트엔드: 전체 테스트를 돌린다."
    ( cd frontend && pnpm test )
    ;;
  related)
    if [ ! -s "$related_abs" ]; then
      echo "관련 파일 목록이 비어 있다: $related_abs" >&2
      echo "detect-changes.sh가 related로 판정했다면 목록이 있어야 한다 — 전체를 돌린다." >&2
      ( cd frontend && pnpm test )
    else
      count="$(wc -l < "$related_abs" | tr -d ' ')"
      echo "프론트엔드: 변경된 소스 ${count}개와 이어진 테스트만 돌린다."
      sed 's/^/  · /' "$related_abs"

      # 목록은 `frontend/` 기준으로 적혀 있다(detect-changes.sh). 인자에 공백이 든
      # 경로는 이 레포에 없으므로 단어 분리를 그대로 쓴다.
      log="$(pwd)/.ci-frontend-vitest.log"
      set +e
      # shellcheck disable=SC2046
      ( cd frontend && pnpm exec vitest related --run $(cat "$related_abs") ) \
          > "$log" 2>&1
      status=$?
      set -e
      cat "$log"

      if ! grep -q 'Test Files' "$log"; then
        echo ''
        echo '⚠️  vitest가 이 변경과 이어진 테스트를 하나도 고르지 못했다.'
        echo '    바뀐 파일을 임포트하는 테스트가 없다는 뜻이고, 전체를 돌려도 결과는 같다.'
        echo '    그래도 덮이지 않은 변경이라는 사실은 남으므로 리뷰에서 확인한다.'
      fi

      if [ "$status" -ne 0 ]; then
        exit "$status"
      fi
    fi
    ;;
  *)
    echo "알 수 없는 범위: $scope" >&2
    exit 1
    ;;
esac

# eslint는 범위를 나누지 않는다. 22초짜리이고(dev #97 실측), `eslint.config.mjs`의
# `no-restricted-imports`가 레포 전체를 대상으로 걸러야 의미가 있는 규칙이다.
( cd frontend && pnpm lint )
