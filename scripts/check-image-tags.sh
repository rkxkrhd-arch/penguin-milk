#!/usr/bin/env sh
# FR-003: 실행 이미지가 latest나 문서에서 금지한 부정확한 태그로 돌아가지 않게 한다.
set -eu

FILES="docker-compose.yml backend/Dockerfile frontend/Dockerfile infra/jenkins/Dockerfile"
[ ! -d ai/docker ] || FILES="$FILES ai/docker/ai-batch.Dockerfile ai/docker/report-generate.Dockerfile ai/docker/collector.Dockerfile"
[ ! -f infra/scheduler/Dockerfile ] || FILES="$FILES infra/scheduler/Dockerfile"
# spark-client·stream-realtime는 apache/spark 위에 얹은 자체 빌드다(008 T050·T054) —
# 고정할 FROM이 docker-compose.yml이 아니라 이 Dockerfile들에 있다.
[ ! -f infra/spark-client/Dockerfile ] || FILES="$FILES infra/spark-client/Dockerfile"
[ ! -f infra/stream-realtime/Dockerfile ] || FILES="$FILES infra/stream-realtime/Dockerfile"
failed=0

if grep -nH ':latest\([[:space:]]\|$\)' $FILES; then
  echo "latest 태그 발견 — FR-003 위반" >&2
  failed=1
fi

require_ref() {
  file="$1"
  ref="$2"
  if ! grep -Fq "$ref" "$file"; then
    echo "$file: 필수 고정 이미지 '$ref'가 없습니다" >&2
    failed=1
  fi
}

require_ref docker-compose.yml 'postgres:16.15'
require_ref docker-compose.yml 'redis:7.4.11'
require_ref docker-compose.yml 'nginx:1.27.5'
require_ref docker-compose.yml 'apache/kafka:3.9.2'
# apache/spark 3.5.7은 이제 docker-compose.yml이 아니라 자체 빌드 Dockerfile들의 FROM에 있다
# (spark-client = psycopg 추가 008 T050, stream-realtime = psycopg·redis 추가 008 T054).
require_ref infra/spark-client/Dockerfile 'apache/spark:3.5.7-scala2.12-java17-python3-r-ubuntu'
require_ref infra/stream-realtime/Dockerfile 'apache/spark:3.5.7-scala2.12-java17-python3-r-ubuntu'
require_ref docker-compose.yml 'prom/prometheus:v3.7.3'
require_ref docker-compose.yml 'prom/pushgateway:v1.11.1'
require_ref docker-compose.yml 'prometheuscommunity/postgres-exporter:v0.18.1'
require_ref docker-compose.yml 'oliver006/redis_exporter:v1.80.0'
require_ref docker-compose.yml 'danielqsj/kafka-exporter:v1.9.0'
require_ref docker-compose.yml 'grafana/grafana:12.3.1'
require_ref docker-compose.yml 'prom/node-exporter:v1.9.1'
require_ref backend/Dockerfile 'gradle:8.10.2-jdk21'
require_ref backend/Dockerfile 'eclipse-temurin:21.0.12_8-jre-jammy'
require_ref frontend/Dockerfile 'node:22.20.0-alpine'
require_ref infra/jenkins/Dockerfile 'jenkins/jenkins:2.568.3-lts-jdk21'
require_ref infra/jenkins/Dockerfile 'docker:29.7.2-cli'
require_ref infra/jenkins/Dockerfile 'node:22.20.0-bookworm-slim'

if [ -d ai/docker ]; then
  require_ref ai/docker/ai-batch.Dockerfile 'python:3.12.14-slim-bookworm'
  require_ref ai/docker/report-generate.Dockerfile 'python:3.12.14-slim-bookworm'
  require_ref ai/docker/collector.Dockerfile 'python:3.12.14-slim-bookworm'
fi

if [ -f infra/scheduler/Dockerfile ]; then
  require_ref infra/scheduler/Dockerfile 'docker:29.7.2-cli'
fi

if [ "$failed" -ne 0 ]; then
  exit 1
fi

echo "실행 이미지 태그 고정 확인 완료"
