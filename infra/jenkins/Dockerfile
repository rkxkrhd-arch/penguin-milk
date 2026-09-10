ARG DOCKER_CLI_IMAGE=docker:29.7.2-cli
ARG NODE_IMAGE=node:22.20.0-bookworm-slim
ARG PNPM_VERSION=11.10.0

FROM ${DOCKER_CLI_IMAGE} AS docker_cli
FROM ${NODE_IMAGE} AS node_runtime

FROM jenkins/jenkins:2.568.3-lts-jdk21

USER root

ARG PNPM_VERSION

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl git openssh-client \
    && rm -rf /var/lib/apt/lists/*

COPY --from=docker_cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker_cli /usr/local/libexec/docker/cli-plugins/docker-compose \
    /usr/local/libexec/docker/cli-plugins/docker-compose
# buildx가 없으면 compose가 레거시(classic) 빌더로 되돌아간다. 레거시는 `ENV`·`CMD`·
# `LABEL` 같은 0바이트 단계에도 컨테이너를 만들었다 커밋하므로, 이미지가 클수록 그 비용이
# 커진다. 2026-09-10 pm A/B 실측(같은 컨텍스트·같은 호스트, ai 이미지 7종):
#   증분 7종 동시   classic 180초 → BuildKit   7초   (CI에서 실제로 겪는 경로)
#   5종 웜 계보     classic 841초 → BuildKit   3초
#   콜드 단일       classic 232초 → BuildKit 338초   (콜드는 BuildKit이 더 느리다)
# 플러그인은 이미 `docker:29.7.2-cli` 안에 v0.36.1로 들어 있었다. 복사만 안 하고 있었다.
COPY --from=docker_cli /usr/local/libexec/docker/cli-plugins/docker-buildx \
    /usr/local/libexec/docker/cli-plugins/docker-buildx
COPY --from=node_runtime /usr/local/ /usr/local/

RUN npm install -g "pnpm@${PNPM_VERSION}" --no-audit --no-fund \
    && docker --version \
    && docker compose version \
    && node --version \
    && npm --version \
    && pnpm --version

COPY plugins.txt /usr/share/jenkins/ref/plugins.txt
RUN jenkins-plugin-cli --plugin-file /usr/share/jenkins/ref/plugins.txt

COPY init.groovy.d/ /usr/share/jenkins/ref/init.groovy.d/

# COPY는 빌드 컨텍스트의 파일 모드를 그대로 옮긴다. clone 당시 umask가 077이었으면
# 600으로 들어오고, 그러면 jenkins 사용자가 기동 중에 ref 파일을 읽지 못해
# init 스크립트가 조용히 건너뛰어진다. 빌드 호스트의 umask와 무관하게 만든다.
RUN chmod 0755 /usr/share/jenkins/ref/init.groovy.d \
    && chmod 0644 /usr/share/jenkins/ref/init.groovy.d/*.groovy \
        /usr/share/jenkins/ref/plugins.txt

USER jenkins
