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
