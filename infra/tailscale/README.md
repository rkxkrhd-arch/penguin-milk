# Tailscale — Grafana를 사설 접근으로 여는 자리

## 왜 여기에는 코드가 없는가

이 디렉터리에는 설정 파일이 없습니다. Tailscale은 Jenkins 배포와 무관한 호스트 수준
인프라라서, compose에 넣지 않고 pm 호스트에 직접 설치해 두었습니다. 그렇게 한 이유는
세 가지입니다.

1. `tailscale serve`가 프록시하는 대상이 `127.0.0.1:3001`입니다. 컨테이너 안에서 돌리면
   그 루프백은 호스트의 루프백이 아니게 되어, Grafana를 가리키지 못합니다.
2. 컨테이너로 띄우려면 `NET_ADMIN`과 `/dev/net/tun`을 줘야 하고, 노드를 자동으로
   참가시키려면 auth key라는 비밀이 하나 더 생깁니다. 호스트 설치는 사람이 브라우저에서
   한 번 승인하는 방식이라 저장할 비밀이 아예 없습니다.
3. 배포 때마다 컨테이너를 다시 만드는데, VPN 연결이 거기에 딸려 끊길 이유가 없습니다.

## 지금 어떻게 되어 있는가 (2026-09-08 구축)

| 항목 | 값 |
| --- | --- |
| 설치 서버 | pm 한 대뿐입니다. Grafana가 pm에 있습니다 |
| 설치 방법 | `curl -fsSL https://tailscale.com/install.sh \| sh` (apt 저장소를 등록합니다) |
| 노드 이름 | `penguinmilk-pm`. `--hostname`으로 못 박아서 MagicDNS 이름이 흔들리지 않습니다 |
| 참가 방법 | `sudo tailscale up --hostname=penguinmilk-pm --accept-dns=false --ssh=false` 가 출력하는 1회용 URL을 브라우저에서 승인했습니다 |
| Serve | `sudo tailscale serve --bg --https=8443 http://127.0.0.1:3001` |
| 접속 주소 | `https://penguinmilk-pm.tail5efabd.ts.net:8443/` |
| Funnel | 켜지 않았습니다. 켜면 공개 인터넷에 열립니다 |

## `--accept-dns=false`를 준 이유

기본값으로 두면 Tailscale이 호스트의 `/etc/resolv.conf`와 systemd-resolved 설정을
고쳐 갑니다. pm은 하둡과 컨테이너가 이름 해석에 의존하는 서버라, 관측 하나를 열자고
그 층을 건드릴 이유가 없습니다. 서버 자신은 다른 tailnet 노드의 이름을 부를 일이
없으므로 잃는 것도 없습니다. 대신 서버에서 MagicDNS 이름으로 확인할 때에는
`curl --resolve penguinmilk-pm.tail5efabd.ts.net:8443:100.90.45.35 ...` 처럼
주소를 직접 알려 줘야 합니다.

## 포트가 8443인 이유

`tailscale serve`는 호스트에 **실제 소켓을 엽니다.** pm에서는 nginx의 docker-proxy가
`0.0.0.0:80`과 `0.0.0.0:443`을 이미 잡고 있어서, `--https=443`으로 두면 tailscaled가
IPv4 tailnet 주소에 소켓을 열지 못합니다. 그런데 **오류를 내지 않고 IPv6에만 조용히
붙습니다.** 그 상태에서는 IPv6로 접속한 사람은 Grafana를 보고 IPv4로 접속한 사람은
서비스 nginx를 보게 되어, 무엇이 잘못됐는지 알아채기가 어렵습니다.
2026-09-08에 `--http=80`으로 실측해서 확인한 내용입니다.

```
# 충돌할 때 — tailscaled가 IPv6에만 붙는다
LISTEN  0.0.0.0:80                       docker-proxy
LISTEN  [fd7a:115c:a1e0::6801:2dd5]:80   tailscaled

# 충돌하지 않을 때 — 둘 다 붙는다
LISTEN  100.90.45.35:8443                tailscaled
LISTEN  [fd7a:115c:a1e0::6801:2dd5]:8443 tailscaled
```

주소에서 `:8443`을 없애려면 nginx의 공개 주소를 `0.0.0.0`에서 특정 IP로 좁혀야 합니다.
그것은 서비스 진입점을 건드리는 일이고, `deploy-pm.sh`가 `http://localhost/health`로
검사하기 때문에 루프백 공개도 함께 유지해야 합니다. 얻는 것이 주소의 겉모습뿐이라
하지 않았습니다.

## `GRAFANA_ROOT_URL`에도 포트를 넣습니다

`.env`의 `GRAFANA_ROOT_URL`은 위 접속 주소와 **같은 문자열**이어야 합니다. 이 값은
`docker-compose.yml`을 거쳐 Grafana의 `GF_SERVER_ROOT_URL`로 들어가고, Grafana가
공유 링크나 알림에 넣을 자기 주소를 스스로 판단할 때 씁니다. 포트를 빼고
`https://penguinmilk-pm.tail5efabd.ts.net/`만 넣으면 Grafana의 `appUrl`도 포트 없이
잡혀, 그 값으로 만든 링크를 그대로 열면 Grafana에 닿지 않습니다(2026-09-08 구축 당시
그렇게 되어 있었습니다). 반드시 `:8443`까지 넣습니다:

```
GRAFANA_ROOT_URL=https://penguinmilk-pm.tail5efabd.ts.net:8443/
```

## 재부팅과 지속성

`tailscaled.service`는 설치할 때 자동으로 enable됩니다. 노드 참가 상태와 serve 설정은
모두 `/var/lib/tailscale/tailscaled.state`에 있어서 재시작해도 그대로 살아납니다.
2026-09-08에 `systemctl restart tailscaled` 후 serve 설정과 접속이 유지되는 것을
확인했습니다.

**노드 키 만료를 꺼 두어야 합니다.** 기본값으로 두면 180일 뒤에 노드가 tailnet에서
떨어지고, 그때 사람이 다시 승인해야 합니다. 관리 콘솔의 Machines에서 `penguinmilk-pm`을
찾아 "Disable key expiry"를 켜 두시기 바랍니다.

## 팀원을 들이는 방법

관리 콘솔(https://login.tailscale.com/admin/users)에서 이메일로 초대합니다. ACL은
기본값 그대로 두었습니다. 기본 정책은 tailnet 구성원끼리 서로 접근을 허용하는 것이고,
이 tailnet에 있는 노드가 pm 하나뿐이라 더 좁힐 대상이 없습니다. 나중에 노드가 늘어나면
그때 Grants로 나누면 됩니다.

**Tailscale에 들어왔다고 Grafana가 열리지는 않습니다.** Grafana의 익명 열람을 껐기
때문에(`docker-compose.yml`의 `GF_AUTH_ANONYMOUS_ENABLED`) 로그인이 한 번 더 필요합니다.
Tailscale이 1차 인증이고 Grafana 계정이 2차 인증입니다.

## 확인 명령

```sh
sudo tailscale status                # 노드 목록과 연결 상태
sudo tailscale serve status          # 무엇을 어디로 프록시하는지
sudo tailscale funnel status         # 반드시 비어 있어야 한다
```
