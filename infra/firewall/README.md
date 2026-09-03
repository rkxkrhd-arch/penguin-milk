# 방화벽 — Docker가 공개한 포트

## 왜 이 디렉터리가 있는가

`ufw`는 Docker가 공개한 포트를 **보지 못한다.** 공개 포트로 오는 패킷은 PREROUTING에서
DNAT된 뒤 FORWARD를 지나가고, ufw의 규칙은 INPUT에 있다. 그래서 이런 일이 벌어진다.

```
$ sudo ufw status
443/tcp   ALLOW  Anywhere
(5432는 어디에도 없다 = 닫혀 있다고 읽힌다)

$ docker ps
postgres  0.0.0.0:5432->5432/tcp   ← 사설망 전체에 열려 있다
```

2026-09-03 pm에서 `DOCKER-USER` 체인이 비어 있고 `/etc/ufw/after.rules`에 ufw-docker
연동도 없음을 확인했다. 즉 이 서버에서 **공개 포트의 출처 제한은 ufw로 표현할 수 없다.**

## 규칙을 넣는 자리

`DOCKER-USER`다. Docker가 FORWARD 맨 앞에서 이 체인으로 보내고, 자기 규칙을 다시 쓸 때도
이 체인은 건드리지 않는다.

```sh
sudo ./docker-postgres-allowlist.sh apply    # 넣는다
sudo ./docker-postgres-allowlist.sh status   # 지금 상태를 본다
sudo ./docker-postgres-allowlist.sh remove   # 되돌린다
```

`ALLOW_FROM`(기본 `172.26.7.47`)·`EXT_IF`(기본 `ens5`)·`PORTS`(기본 `5432 9094`)로 바꾼다.

## 두 가지 주의

**인터페이스로 좁혀야 한다.** `--dport 5432`만으로 DROP하면 `backend → postgres` 같은
컨테이너 사이 통신까지 끊긴다 — 그것도 브리지 사이 FORWARD를 지난다. 그래서 밖에서
들어온 것(`-i ens5`)만 거른다. 호스트 자신이 만든 패킷은 FORWARD를 지나지 않으므로
pm의 NodeManager는 이 규칙과 무관하게 붙는다.

**재부팅하면 사라진다.** `docker-postgres-allowlist.service`를 심링크로 걸어 두면 Docker가
뜬 뒤 한 번 다시 넣는다. 설치 명령은 그 파일 주석에 있다.

## 포기하고 닫는 법

포트 공개 자체를 되돌리려면 `.env`의 `POSTGRES_PUBLISHED_PORT`를 `127.0.0.1:5432`로
바꾸고 `postgres`를 재생성한다. 그러면 이 규칙은 없어도 된다 — 다만 YARN executor가
PostgreSQL에 닿지 못해 새벽 배치 체인이 단계 ②에서 다시 막힌다(T063).
