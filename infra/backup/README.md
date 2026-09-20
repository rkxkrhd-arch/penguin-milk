# infra/backup

| 파일 | 어디서 | 무엇을 |
| --- | --- | --- |
| `pg_backup.sh` | pm(scheduler crond 03:30) · pma(호스트 crontab 03:30) | DB 전체 `pg_dump -Fc`, 볼륨 밖 보관, 7일 |
| `snapshot-pipeline-tables.sh` | pm은 `dump`/`dump-stream`, pma는 `restore` | 파이프라인 산출물 표만 pm → pma로 옮긴다 |
| `sync-pipeline-from-pm.sh` | pma(호스트 crontab 21:30 · 23:30 UTC = 06:30 · 08:30 KST) | pm에 ssh로 붙어 `dump-stream`을 받아 `restore`까지 한다 |
| `macro96/` | 일회성 | `macro_daily` 목 96행 교정 |

## pma가 매일 pm 뉴스를 받는 구조 (S15P21E103-284)

```
pma crontab 21:30, 23:30 UTC (= 06:30, 08:30 KST — 호스트가 UTC라 크론에는 UTC로 적는다)
  └─ sync-pipeline-from-pm.sh
       ├─ ssh -i ~/.ssh/penguinmilk-pm-sync ubuntu@<pm 사설 IP>   ← forced command: dump-stream
       │     pm: snapshot-pipeline-tables.sh dump-stream → tar(stdout)
       ├─ tar 해제 → shared/data/snapshots/pipeline-<stamp>.dump{,.flyway,.presets.sql}
       └─ snapshot-pipeline-tables.sh restore
             ① replay_week_view → 스테이징 보존
             ② scenario_preset  INSERT ... ON CONFLICT DO NOTHING
             ③ TRUNCATE 대상 표 + pg_restore --data-only --single-transaction
             ④ replay_week_view 되돌림 (토픽·세션이 있는 행만)
```

- 방향은 **pma → pm 당김**이다. pm은 pma 접속 키를 갖지 않는다(adr/0001).
- 새벽 체인은 05:48 KST 안팎에 끝난다. 06:30이 정상 경로, 08:30은 체인이 늦은 날의 보험이다.
  두 번 모두 성공해도 같은 내용을 다시 넣는 것이라 해가 없다.
- Flyway 버전이 pm과 다르면 복원하지 않는다. main을 pma에 배포하기 전에는 이 크론이 매번
  "Flyway 버전 불일치"로 끝나는 것이 정상이다.

### pm 쪽 준비 (호스트, 저장소 밖 — 한 번만)

pma에서 키를 만든다.

```sh
ssh-keygen -t ed25519 -N '' -C penguinmilk-pm-sync -f ~/.ssh/penguinmilk-pm-sync
cat ~/.ssh/penguinmilk-pm-sync.pub
```

pm의 `~/.ssh/authorized_keys`에 **forced command를 붙여** 한 줄을 넣는다. 이 키로는 아래 명령
말고 아무것도 실행할 수 없고, 포트 포워딩·pty·에이전트도 막힌다. 경로에 `current` 심링크를
쓰므로 배포가 스크립트를 바꿔도 따라간다.

```
command="COMPOSE_PROJECT_NAME=s15p21e103 sh /home/ubuntu/penguinmilk-deploy/current/infra/backup/snapshot-pipeline-tables.sh dump-stream",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ssh-ed25519 AAAA... penguinmilk-pm-sync
```

pma `shared/.env`에 pm 사설 IP를 적는다. `deploy-pma.sh`가 이 값으로 크론을 등록한다.

```
PM_PRIVATE_IP=<pm 사설 IP>
```

### 손으로 한 번 돌리기 (pma)

```sh
PM_SYNC_HOST=<pm 사설 IP> COMPOSE_PROJECT_NAME=s15p21e103-pma \
  SNAPSHOT_DIR=/home/ubuntu/penguinmilk-deploy/shared/data/snapshots \
  sh /home/ubuntu/penguinmilk-deploy/current/infra/backup/sync-pipeline-from-pm.sh
```

로그는 `shared/data/snapshots/sync.log`에 쌓인다(크론이 붙인다).

### 옮기지 않는 것

`users` `wallet` `position` `orders` `rival` `ranking_snapshot` `replay_session` — pma가 원본이다.
`replay_week_view`는 사용자 데이터라 옮기지 않되 복원 앞뒤로 보존한다. `company` `metric_help`는
양쪽 seed가 같고, `flyway_schema_history`는 스키마 상태다. 목록은 `snapshot-pipeline-tables.sh`의
`ALLOW` `UPSERT` `PRESERVE` `DENY`가 유일한 진실이다.
