# 008 FR-012 — 새벽 배치 스케줄러
#
# 이 컨테이너는 잡을 직접 실행하지 않는다. Docker 소켓으로 이미 떠 있는 컨테이너에
# `docker exec`해서 007의 잡을 부른다(arch/infra.md §1). 그래서 파이썬·Spark 런타임이
# 필요 없고, 이미지가 얇아 배치 시간대 밖에는 자원을 거의 쓰지 않는다.
#
# 베이스가 docker CLI 이미지인 이유: 잡을 부르는 데 필요한 건 docker 클라이언트뿐이다.
FROM docker:29.7.2-cli

# busybox crond는 TZ를 안 보면 UTC로 돈다 — 05:30 KST가 14:30 KST가 된다.
RUN apk add --no-cache tzdata
ENV TZ=Asia/Seoul

COPY pipeline-daily.sh /opt/scheduler/pipeline-daily.sh
COPY crontab /etc/crontabs/root
RUN chmod +x /opt/scheduler/pipeline-daily.sh

# 베이스 이미지의 entrypoint(docker-entrypoint.sh)를 비운다 — 여기서는 cron이 PID 1이다.
ENTRYPOINT []
# -f 포그라운드, -l 8 로 crond 자체 로그를 컨테이너 로그로 흘린다.
CMD ["crond", "-f", "-l", "8"]
