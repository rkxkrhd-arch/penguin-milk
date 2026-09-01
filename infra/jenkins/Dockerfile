ARG DOCKER_CLI_IMAGE=docker:29.7.2-cli
ARG NODE_IMAGE=node:22.20.0-bookworm-slim
ARG PNPM_VERSION=11.10.0

FROM ${DOCKER_CLI_IMAGE} AS docker_cli
FROM ${NODE_IMAGE} AS node_runtime

FROM jenkins/jenkins:2.568.2-lts-jdk21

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

USER jenkins
