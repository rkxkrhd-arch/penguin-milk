# US5 비기능 검증 (008 FR-022 · SC-009)

목표 대비 실측을 표로 남기는 것이 이 디렉터리의 일이다. 결과는 `results.md`에 있다.

## 무엇으로 재는가

`ab`·`wrk`·`hey`가 pm·pma에 없다(2026-09-03 확인). 서버에 도구를 새로 깔지 않고
파이썬 표준 라이브러리로 필요한 만큼만 만들었다 — 시나리오가 재는 것은 초당 200건
수준이고 그 정도는 스레드 풀로 충분하다. 덕분에 `pma`에서도 같은 스크립트가 돈다.

공용 도구는 `lib/harness.py`다. 분위수는 **성공 표본만으로** 계산하고 성공률을 따로
적는다 — 실패를 빼고 p95만 보면 좋아 보인다. 연결은 재사용한다(`fetch_keepalive`):
매 요청 TLS 핸드셰이크를 하면 서버가 아니라 클라이언트를 재게 된다.

## 어떻게 돌리는가

전부 `pm`에서 돌린다. 발표 서버(`pma`)는 부하 대상이 아니다.

| 시나리오 | 명령 | 부작용 |
| --- | --- | --- |
| AC1 환율 일관성 | `python3 nf01_fx_consistency.py` | 없음 — DB·Redis 읽기만 |
| AC2 환율 계층 폴백 | `bash fx-stale.sh` | `fx:usdkrw` 캐시 1회 삭제(즉시 재생성) |
| AC3 주문 동시 제출 | `python3 load_test.py --scenario ac3 --company-id <저가 US 종목>` | **주문이 실제로 들어간다** |
| AC4 랭킹 조회 폭주 | `python3 load_test.py --scenario ac4 --rps 200 --seconds 10` | 없음 — 조회만 |
| AC5 검색 인덱스 유/무 | `python3 search_index_ab.py --allow-ddl` | **인덱스를 지웠다 되살린다** |
| AC6 장 개폐 경계 | `python3 market_boundary.py --watch 3 --interval 60` | 없음 |

## 세션이 필요한 시나리오

AC3·AC4는 로그인 세션을 요구한다(`/api/ranking`·`/api/orders`, 헌법 VII). 스크립트로
구글 OAuth를 통과할 수 없고, Redis에 세션을 위조하거나 테스트 전용 로그인 경로를 만드는
것은 인증 우회라 하지 않는다.

브라우저에서 로그인해 `SESSION` 쿠키를 얻어 환경 변수로 넘긴다.

```sh
NF_SESSION_COOKIE='SESSION=...' python3 load_test.py --scenario ac4
```

없으면 그 시나리오만 건너뛰고 이유를 남긴다 — 조용히 0건으로 통과시키지 않는다.
**쿠키는 그 계정의 비밀번호와 같다.** 파일이나 커밋에 남기지 않고, 측정이 끝나면
로그아웃해 무효화한다.

POST는 CSRF 토큰도 필요하다. 브라우저가 하는 것과 같은 절차를 밟는다 — GET 한 번으로
`XSRF-TOKEN` 쿠키를 받아 `X-XSRF-TOKEN` 헤더로 되돌려준다.

## 언제 돌려야 의미가 있는가

- **AC3**: 장이 열려 있어야 한다. 닫혀 있으면 `409 MARKET_CLOSED`로 즉시 거절되고,
  거절된 요청은 DB 쓰기를 만들지 않아 시나리오가 재려는 것을 재지 못한다.
  KR 09:00~15:30 · US 22:30~05:00 (KST). 다음 경계는 `market_boundary.py`가 알려 준다.
- **AC5**: `keyword` 테이블에 데이터가 있어야 한다. 85행 규모에서는 플래너가 trgm 인덱스를
  쓰지 않아 유/무 차이가 측정 노이즈에 묻힌다.
- **AC4**: 서버가 한가할 때. 새벽 배치와 겹치면 배치를 재게 된다.
- **AC6**: 경계 시각 ±1분. 그 순간이 아니면 전환을 볼 수 없다.

## 파괴적인 것에는 가드를 둔다

- `search_index_ab.py`는 `--allow-ddl` 없이는 DDL을 건드리지 않고, 지우기 전에 정의를 떠
  두고 `finally`에서 되살린다. 되살리기가 실패하면 수동 복구 SQL을 출력한다.
  프로젝트 이름에 `pma`가 들어가면 아예 거부한다.
- `fx-stale.sh`는 캐시 키 하나만 지운다. 그 키는 다음 요청이 즉시 다시 채운다.
- `load_test.py`의 AC3은 주문을 실제로 넣는다. 잔액 안에 드는 저가 종목을 `--company-id`로
  지정한다 — 잔액을 넘기면 대부분 `INSUFFICIENT_CASH`가 되어 쓰기 부하가 생기지 않는다.

## `switch_probe.py` — Blue-Green 전환 중 요청 실패 (US3/AC3, SC-003)

요청을 계속 흘리면서 그 도중에 **실제 배포 스크립트 전체**를 돌린다. 전환은 순간이라
"전환 뒤에 확인"으로는 잡히지 않는다.

```
python3 switch_probe.py --base https://j15e103.p.ssafy.io --path /health   --switch-cmd 'cd <릴리스> && COMPOSE_PROJECT_NAME=<프로젝트> bash deploy/switch-blue-green.sh'
```

**가드와 주의**

- `--switch-cmd`를 비우면 부하만 흘린다. 전환을 일으키지 않으므로 아무 상태도 바꾸지 않는다.
- 전환은 **활성 색상을 바꾼다**. 두 번 돌리면 제자리로 온다 — 한 번만 돌리고 끝내면
  다음 사람이 반대 색상에서 시작한다.
- `COMPOSE_PROJECT_NAME`을 반드시 준다. 릴리스 디렉터리 이름이 커밋 SHA라서 그것이
  프로젝트 이름이 되고, `docker compose exec nginx`가 `service "nginx" is not running`으로
  조용히 어긋난다(2026-09-03에 걸렸다).
- `--switch-cmd`를 파이프(`| tail`)로 끝내지 않는다. 파이프의 종료 코드는 마지막 명령의
  것이라 전환 실패가 성공으로 읽힌다.
- 전환을 일으키는 쪽과 요청을 보내는 쪽이 같은 호스트여도 된다 — 이 시나리오가 세는 것은
  지연이 아니라 실패 건수다.
