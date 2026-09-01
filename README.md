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

## 포트 규칙

| 포트 | 주인 | 언제 쓰나 |
| --- | --- | --- |
| **3000** | **프론트 개발 서버 (`pnpm dev`)** | 프론트 화면을 만들 때. `next.config.ts`의 rewrites가 `/api`·`/oauth2`를 `BACKEND_ORIGIN`(기본 `http://localhost:18080`)으로 넘겨 주므로 이 포트 하나로 자급된다 |
| **80** | nginx (통합 스택) | `docker compose --profile core up`으로 전체를 확인할 때. blue-green 전환과 OAuth 콜백 때문에 통합 스택의 입구는 하나여야 한다 |
| 18080 / 18081 | backend-blue / backend-green | 백엔드 직접 호출·디버깅 |

**frontend 컨테이너는 호스트에 포트를 열지 않는다.** 열면 `/api`가 붙지 않는 반쪽짜리 앱이 3000에 하나 더 생겨서
개발 서버와 충돌하고, 개발자가 그 함정에 빠진다. nginx가 `frontend:3000`으로 붙는 것으로 충분하다.

그래서 **`pnpm dev`와 `docker compose up`을 동시에 띄울 수 있다.**

### 프론트 개발 시작

> 📘 **화면을 만들기 전에 [`frontend/AGENTS.md`](frontend/AGENTS.md)를 읽는다.**
> 색 토큰·상태 처리(toast 금지)·쿼리 키·접근성·테스트 규칙이 거기 있고,
> 규칙마다 **어겼을 때 무슨 일이 나는지**가 붙어 있다.

```bash
cd frontend
pnpm install          # 패키지 매니저는 pnpm (package-lock.json 쓰지 말 것)
pnpm gen:api          # 계약(openapi.yaml) → src/api/schema.d.ts 재생성
pnpm dev              # http://localhost:3000
```

`pnpm dev`는 포트를 3000으로 고정한다. 3000이 막혀 있으면 조용히 다른 포트로 옮겨가지 않고
`EADDRINUSE`로 즉시 실패한다 — 3001은 `full` 프로파일의 grafana 자리라 흘러들면 안 된다.

> **처음 한 번: 서비스 워커 정리.** `localhost:3000`은 이 머신의 모든 Node 프로젝트가 공유하는 오리진이다.
> 다른 프로젝트가 등록해 둔 서비스 워커(예: MSW)가 남아 있으면 우리 `/api` 요청을 가로채 엉뚱한 실패를 만든다.
> DevTools → Application → Service Workers → 해당 항목 **Unregister** (또는 `chrome://serviceworker-internals`).
> 증상: dev 콘솔에 `GET /mockServiceWorker.js 404`가 반복되고 화면에 `일시적으로 불러올 수 없습니다`가 뜬다.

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
