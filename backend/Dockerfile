# 골격 단계 스텁 — /health 만 응답한다. 실제 로직은 001 이슈부터 채워진다.
FROM gradle:8.10.2-jdk21 AS build
WORKDIR /app

# **이 한 줄이 없으면 아래 레이어 분리가 아무 효과도 내지 않는다.** `gradle:8.10.2-jdk21`은
# `/home/gradle/.gradle`을 VOLUME으로 선언하고(`docker image inspect` 실측:
# `Volumes: {"/home/gradle/.gradle":{}}`), 이미지는 root로 돌면서 `GRADLE_USER_HOME`을
# 비워 둔다. VOLUME으로 선언된 경로에 `RUN`이 쓴 것은 레이어에 남지 않으므로, 의존성을
# 미리 받아도 다음 `RUN`은 빈 캐시에서 다시 시작한다.
#
# 2026-09-09 pm 실측으로 확인했다. 이 줄 없이 레이어만 분리했더니 의존성 레이어는
# `Using cache`로 걸렸는데도 재빌드가 156초에서 285초로 **더 느려졌다**(같은 것을 두 번
# 받는다). 그때 빌드 스테이지 안에서 `/root/.gradle`과 `/home/gradle/.gradle` 양쪽 모두
# 받아 둔 jar이 0개였다. 그래서 캐시를 볼륨이 아닌 경로로 옮긴다.
ENV GRADLE_USER_HOME=/gradle-home

# 의존성만 받는 레이어를 `COPY src` **위에** 둔다(S15P21E103-195). 아래 `COPY src`가 이
# 레이어를 무효화하지 않으므로, 자바 파일만 바뀐 재빌드는 의존성을 다시 받지 않는다.
#
# 종전에는 `COPY src` 다음 줄에서 바로 `gradle bootJar`를 불렀다. 그러면 자바 파일 한
# 글자만 바뀌어도 그 RUN 레이어가 깨지고, 컨테이너 안에서 Spring Boot 의존성 전체를
# 처음부터 다시 받았다. 2026-09-08 dev #20의 verify 스테이지가 431.9초였고 그 안에서
# 이 빌드가 319초였다(`RUN gradle bootJar` → `Running in af6ba483ecae` 06:21:32 →
# `Image penguinmilk-ci-20-backend-blue Built` 06:26:51).
#
# 태스크 선택 근거는 build.gradle.kts의 `resolveCiDependencies` 주석에 실측과 함께 있다.
#
# BuildKit 캐시 마운트(`RUN --mount=type=cache`)를 쓰지 않는 이유: Jenkins 컨테이너에
# 들어 있는 docker CLI 플러그인은 `docker-compose` 하나뿐이고 buildx가 없다
# (infra/jenkins/Dockerfile이 그 둘만 복사한다). 그래서 파이프라인의 이미지 빌드는
# 레거시 빌더로 돌고("Sending build context to Docker daemon" · "Step 1/19" ·
# "Using cache"가 로그에 그대로 남는다), 캐시 마운트는 그 빌더에서 문법 오류가 된다.
# 캐시 마운트를 쓰려면 Jenkins 이미지를 먼저 고쳐 다시 띄워야 하므로 여기서는 레이어
# 분리만 한다.
COPY build.gradle.kts settings.gradle.kts ./
RUN gradle resolveCiDependencies --no-daemon
COPY src ./src
RUN gradle bootJar --no-daemon

FROM eclipse-temurin:21.0.12_8-jre-jammy
# curl은 docker-compose.yml의 backend healthcheck가 부른다. 지우면 컨테이너가 영영
# healthy가 되지 않고, nginx가 `condition: service_healthy`로 걸려 있어 `up -d`가
# 통째로 죽는다.
RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/build/libs/*.jar app.jar
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]
