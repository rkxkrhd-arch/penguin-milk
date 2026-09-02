#!/usr/bin/env bash
# 호환용 래퍼 — pm/pma 공용 스크립트로 통합됐다(deploy/enable-https.sh). 기존 런북 명령을 깨지 않기 위해 남긴다.
exec "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/enable-https.sh" pm "$@"
