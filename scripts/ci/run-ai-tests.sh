#!/usr/bin/env sh
# 008 T053 — 007 파이썬 테스트를 CI에서 돌린다 (FR-016, 헌법 IX).
#
# 이 스테이지가 없던 동안 007 코드는 게이트 없이 머지됐다. `ai/tests`에 319개가 있고
# 그중 `test_valuation.py`가 NF-01 산식 대조(랭킹 점수 = 지갑 총 평가자산, 동일 환율,
# 007 T061)라, 헌법 IX의 "NF-01 실패는 dev 머지 차단"이 백엔드 쪽만 닫힌 상태였다.
#
# 왜 작업 트리를 통째로 마운트하는가: ai 이미지에는 `ai/`만 들어 있는데 테스트는
# `Path(__file__).resolve().parents[2]`로 리포 루트를 잡아 `jobs/`와 `seed/pipeline`을
# 찾는다(test_valuation.py는 `jobs/stream_realtime.py`를, test_financial_normalize.py는
# `seed/pipeline/generate_mock.py`를 임포트한다). `/work`에 붙이고 `/work/ai`에서 돌리면
# 그 상대 경로가 그대로 성립한다 — 테스트를 고치지 않아도 된다.
#
# 왜 entrypoint를 덮는가: `ai-batch`는 상시 대기 스텁이라 entrypoint가 `tail -f /dev/null`
# 이다. 덮지 않으면 명령이 tail의 인자로 붙어 영원히 매달린다(2026-09-03에 실제로 걸렸다).
#
# 왜 PUSHGATEWAY_URL을 비우는가: 서버 `.env`에 값이 있으면
# `test_emit_falls_back_to_log_without_gateway`가 그 값을 주워 실패한다. CI 결과가
# 서버 설정에 따라 달라져서는 안 된다.
#
# 왜 PG_DSN도 비우는가: 같은 함정인데 방향이 반대다. 여기서 새는 것은 값이 아니라
# **빈 껍데기**다. compose가 `PG_DSN`을 다섯 조각으로 조립하는데
# (`postgresql://${POSTGRES_USER}:...@${POSTGRES_HOST}:...`) Jenkins 워크스페이스에는
# `.env`가 없어 다섯이 모두 빈 문자열이다. 결과는 `postgresql://:@:/` — 쓸모는 없는데
# **비어 있지도 않다.** `batch/run.py`의 `_load_macro_rows`는 `if pg_dsn:`으로 갈라지므로
# 이 껍데기가 관문을 통과해 PG 경로로 가고, `--macro-csv` 대체 경로에 닿지 못한다.
# 그러면 psycopg가 빈 host를 libpq 기본값인 유닉스 소켓으로 해석해
# `/var/run/postgresql/.s.PGSQL.5432`를 두드리다 죽는다 — 컨테이너에 postgres는 없다
# (`--no-deps`). dev #96에서 `test_backfill_over_real_partitions` 하나가 이렇게 깨졌다.
# 319개 중 실제 `process_partition`을 관통하는 유일한 테스트라 그것만 걸렸다.
# 비우면 CSV 경로로 가고 DB 쓰기도 건너뛴다 — 그 테스트가 원래 의도한 길이다.
# `test_pg_upsert.py`는 `-m 'not integration'`(ai/pyproject.toml)으로 애초에 빠지므로
# 이 값에 영향받지 않는다.
#
# 왜 pytest를 그 자리에서 설치하는가: 운영 이미지에 테스트 도구를 넣지 않는다는 007 결정
# (`requirements-dev.txt` 첫 줄)을 존중한다. 받는 것은 pytest·ruff 두 개뿐이라 몇 초다.
#
# 수동 실행: WORKSPACE=$(pwd) sh scripts/ci/run-ai-tests.sh
set -eu

WORKSPACE="${WORKSPACE:-$(pwd)}"

if ! docker compose --profile data config --services > /tmp/ai-test-services 2>/dev/null; then
    echo "compose 설정을 읽을 수 없다" >&2
    exit 1
fi
if ! grep -Fxq -- ai-batch /tmp/ai-test-services; then
    echo "ai-batch 서비스가 이 커밋에 없음 — 파이썬 테스트 생략"
    rm -f /tmp/ai-test-services
    exit 0
fi
rm -f /tmp/ai-test-services

exec docker compose --profile data run --rm --no-deps -T \
    --entrypoint sh \
    -e PUSHGATEWAY_URL= \
    -e PG_DSN= \
    -v "$WORKSPACE:/work" \
    -w /work/ai \
    ai-batch -c 'pip install -q -r requirements-dev.txt && exec python -m pytest -q -p no:cacheprovider --junitxml=/work/ai-test-results.xml'
