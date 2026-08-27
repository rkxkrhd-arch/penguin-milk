# penguin-milk

전체 기획·아키텍처·스펙 문서는 Cushion `penguin-milk` 라이브러리에 있습니다 — `AGENTS.md` 참고.

## 로컬에서 core 프로파일 띄우기

```bash
git clone <repo>
cd S15P21E103
docker compose --profile core up
```

`.env` 없이도 기본값으로 뜹니다(개발용 안전한 기본값). 구글 OAuth 등 실제 키가 필요해지면
`.env.example`을 `.env`로 복사해 값을 채우세요 — `.env`는 git에 커밋되지 않습니다.

기동하면:
- `http://localhost/` — 프론트
- `http://localhost/health` — 백엔드 헬스체크 (활성 blue/green 중 하나)

## 프로파일

| 프로파일 | 포함 | 용도 |
| --- | --- | --- |
| `core` | postgres · redis · backend-blue/green · frontend · nginx | 프론트/백엔드 개발 (지금 여기까지 구현됨) |
| `data` | + kafka · hdfs · yarn · spark · ai-batch · report-generate | 데이터 파이프라인 개발 (아직 미구현) |
| `full` | 전부 + prometheus · grafana | 통합 테스트 · 발표 (아직 미구현) |

## 배포

`deploy/switch-blue-green.sh` — nginx의 활성 backend를 blue/green 사이에서 무중단 전환.
로컬에서 그대로 실행해 리허설 가능. 서버 배포 시 CI(`.gitlab-ci.yml`의 `deploy:server-b`)가
SSH로 서버에서 동일 스크립트를 실행합니다.
