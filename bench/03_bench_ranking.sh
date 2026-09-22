#!/usr/bin/env bash
# 012 벤치 사용자를 ranking:live ZSET에 올린다 (Task 0-2)
#
# 왜 필요한가: /api/ranking은 ZSET에 있는 사람만 보여 준다. 벤치 사용자 500명이 DB에만
# 있으면 순위표가 3행짜리로 남아 무한 스크롤이 재현되지 않는다(페이지가 하나뿐이다).
#
# 왜 점수를 직접 넣는가: 이 측정의 대상은 **읽기 경로**다. RankingService는 점수를 다시
# 계산하지 않고 ZSET에 있는 값을 읽어 정렬만 한다(NF-01 — 점수의 출처는 valuate() 하나).
# 그래서 읽기 비용은 점수의 값이 아니라 ZSET 크기에 달려 있고, 여기서 평가 산식을 다시
# 쓰면 NF-01이 막는 중복만 생긴다. 운영에서 이 키를 채우는 것은 RankingRefresher와 007
# 스트림이고, 이 스크립트는 그 둘이 했을 자리를 측정용으로 대신한다.
#
# 점수를 사용자마다 흩는 이유: 전원이 같은 점수면 동점 정렬(확인율 → 닉네임)만 타서
# 실제 분포와 달라진다.
set -euo pipefail

cd "$(dirname "$0")/.."

PSQL=(docker compose exec -T postgres psql -U penguinmilk -d penguinmilk -tAq)
REDIS=(docker compose exec -T redis redis-cli)

ids=$("${PSQL[@]}" -c \
  "select u.id from users u where u.nickname like 'bench%' order by u.id;" 2>/dev/null)

# 파이프 안에서 센 값은 서브셸에 갇혀 밖으로 나오지 않는다. 미리 센다.
count=$(grep -c . <<< "$ids")

{
  while read -r id; do
    [ -z "$id" ] && continue
    # 1,000만 원 언저리에서 사용자마다 다르게. 결정적이라 다시 돌려도 같은 순위가 나온다.
    score=$(( 10000000 + (id * 37) % 4000000 - 2000000 ))
    printf 'ZADD ranking:live %s %s\r\n' "$score" "$id"
  done <<< "$ids"
  printf 'SET ranking:updated_at %s\r\n' "$(date +%s)"
} | "${REDIS[@]}" --pipe 2>/dev/null

echo "ranking:live에 ${count}명 등재"
"${REDIS[@]}" ZCARD ranking:live 2>/dev/null | tail -1 | sed 's/^/ZSET 전체 크기: /'
