# 2. 외부 서비스 정보

프로젝트가 호출하는 외부 서비스와, 각 서비스를 쓰려면 무엇을 가입·발급해야 하는지 정리했습니다.
비밀값은 저장소에 없습니다. 실제 키는 서버 `shared/.env`에만 있고, 이 문서에는 **변수 이름과 발급 절차**만 적습니다.

## 한눈에 보기

| 서비스 | 무엇에 쓰나 | 가입·발급 필요 | 환경 변수 | 쓰는 컨테이너 |
| --- | --- | --- | --- | --- |
| Google OAuth 2.0 (OIDC) | 로그인 | 필요 (Google Cloud Console) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | backend |
| 한국투자증권 KIS Open API | 국내·미국 현재가, 일봉, 휴장일, 실시간 체결 | 필요 (KIS Developers) | `KIS_APP_KEY`, `KIS_APP_SECRET` | collector-price, collector-batch |
| 한국수출입은행 환율 API | USD 매매기준율 | 필요 (무료 키) | `KOREAEXIM_API_KEY` | collector-fx, collector-batch |
| 한국은행 ECOS | 국고채 3년 금리 | 필요 (무료 키) | `ECOS_API_KEY` | collector-batch |
| 금융감독원 DART OpenAPI | 국내 기업 재무 | 필요 (무료 키) | `DART_API_KEY` | collector-batch |
| SEC EDGAR | 미국 기업 재무 (XBRL) | 불필요 (User-Agent만) | `EDGAR_USER_AGENT` | collector-batch |
| GDELT GKG 2.1 | 5개국 경제 뉴스 (15분 파일) | 불필요 | 없음 | collector-news-gdelt, backfill |
| 국내 언론사 RSS 6개 | 국내 뉴스 | 불필요 | 없음 (`ai/filters/rss_feeds.csv`) | collector-news-rss |
| SSAFY GMS (LLM 프록시) | 토픽 제목·요약 생성 (Gemini 2.5 Flash-Lite) | 필요 (SSAFY 팀 키) | `GMS_KEY` | report-generate **만** |
| HuggingFace Hub | 임베딩 모델 `intfloat/multilingual-e5-small` 다운로드 | 불필요 (첫 실행에 인터넷) | 없음 | ai-batch |
| Google Analytics 4 | 화면 사용 분석 (동의한 사용자만) | 측정 ID는 코드에 포함 | 없음 | frontend |
| Let's Encrypt | TLS 인증서 | 불필요 (도메인만) | `TLS_DOMAIN`, `TLS_EMAIL` | nginx (certbot) |
| Mattermost Incoming Webhook | CI/CD 결과 알림 | 필요 (팀 채널) | Jenkins Credentials `mattermost-webhook-url` | Jenkins |
| GitLab (lab.ssafy.com) | 소스 저장소, Jenkins 멀티브랜치 소스 | SSAFY 계정 | Jenkins Credentials | Jenkins |
| Docker Hub | 공개 이미지 pull | 불필요 (push 없음) | 없음 | 전부 |
| Tailscale | Grafana를 사설망으로만 열기 | 계정 필요 (호스트 설치) | 없음 (저장소에 키 없음) | pm 호스트 |
| Maven Central / PyPI (PyTorch CPU 인덱스) | 빌드 의존성 | 불필요 | 없음 | 빌드 시 |

**쓰지 않는 것**: 카카오·네이버 로그인, 이메일·SMS, 결제, AWS S3 같은 외부 저장소, Sentry. `.env.example`의 `NAVER_CLIENT_ID/SECRET`은 읽는 코드가 없습니다. JWT도 쓰지 않습니다 — 세션은 Spring Session이 Redis에 저장합니다(쿠키 `SESSION`, 7일).

---

## 2-1. Google OAuth 2.0 (로그인)

- **용도**: 유일한 로그인 수단. scope는 `openid` 하나이고 이메일·프로필은 받지 않습니다. 사용자 식별은 Google `sub`로 하며(`users.google_sub`), 토큰 원문은 보관하지 않습니다.
- **설정 위치**: `backend/src/main/resources/application.yml` `spring.security.oauth2.client.registration.google`, `SecurityConfig.java` `.oauth2Login`
- **발급 절차**
  1. https://console.cloud.google.com → 프로젝트 생성 → API 및 서비스 → OAuth 동의 화면(외부, 테스트 사용자 등록 또는 게시)
  2. 사용자 인증 정보 → OAuth 클라이언트 ID → 웹 애플리케이션
  3. **승인된 리디렉션 URI**에 아래를 등록합니다. 백엔드는 `GOOGLE_REDIRECT_URI`를 읽지 않고 Spring 기본 경로를 쓰므로 콘솔 등록값이 기준입니다.
     - 로컬: `http://localhost/login/oauth2/code/google`
     - pm: `https://j15e103.p.ssafy.io/login/oauth2/code/google`
     - pma: `https://j15e103a.p.ssafy.io/login/oauth2/code/google`
  4. 클라이언트 ID·시크릿을 `.env`의 `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`에 넣습니다.
- 프록시(nginx) 뒤에서 원래 주소를 알도록 `server.forward-headers-strategy: framework`가 켜져 있습니다.
- 값이 없어도 백엔드는 기동합니다(`unset` 기본값). 로그인 버튼만 동작하지 않습니다.

## 2-2. 한국투자증권 KIS Open API

- **용도**
  - REST: 국내·미국 현재가 폴링(기본 60초, 미국은 15분 지연), 국내·해외 일봉 백필, 국내 휴장일, 매크로 대용 ETF(USO 유가·GLD 금값), 벤치마크 SPY
  - WebSocket: 국내 상위 종목 실시간 체결(`H0STCNT0`). `PRICE_REALTIME`에 값을 넣으면 켜집니다
- **엔드포인트** (`ai/collector/price_kis.py`, `kis_ws.py`)
  - REST base: `https://openapi.koreainvestment.com:9443` (`KIS_BASE_URL`로 변경 가능)
  - 토큰: `POST /oauth2/tokenP` (24시간 유효, `~/.penguinmilk-kis-token.json`에 캐시, 1분 1회 제한)
  - 국내 현재가 `/uapi/domestic-stock/v1/quotations/inquire-price` (TR `FHKST01010100`)
  - 해외 현재가 `/uapi/overseas-price/v1/quotations/price` (`HHDFS00000300`)
  - 국내 일봉 `/uapi/domestic-stock/v1/quotations/inquire-daily-itemchartprice` (`FHKST03010100`)
  - 해외 일봉 `/uapi/overseas-price/v1/quotations/dailyprice` (`HHDFS76240000`, 1회 100행)
  - 휴장일 `/uapi/domestic-stock/v1/quotations/chk-holiday` (`CTCA0903R`, 하루 1회 권고)
  - WebSocket: `ws://ops.koreainvestment.com:21000/tryitout/{tr_id}`, 접속키는 `POST /oauth2/Approval`
- **발급 절차**: https://apiportal.koreainvestment.com → 회원가입 → 계좌 개설(실전 또는 모의) → API 신청 → App Key / App Secret 발급. **이 프로젝트는 실전투자 도메인만 씁니다**(모의투자 도메인 문자열이 코드에 없음). 조회만 하므로 주문 권한은 필요 없습니다.
- **한도와 제약** (코드 주석 실측)
  - 초당 거래건수 제한(`EGW00201`)이 앱키 단위입니다. 호출 간격 0.2초(`KIS_MIN_CALL_INTERVAL`), 한도에 걸리면 지수 백오프
  - WebSocket은 한 세션 41종목까지(`OPSP0008`), 앱키 하나로 세션 하나만(`OPSP8996 ALREADY IN USE`)
  - 키가 없으면 `collector-price`는 기동을 거부합니다

## 2-3. 한국수출입은행 환율 API

- **용도**: 영업일 11:00 KST 고시 USD 매매기준율(`deal_bas_r`). 화면의 "오늘의 기준환율"과 미국 종목 원화 환산에 씁니다. 과거 환율 소급(2016-08 ~)에도 씁니다.
- **엔드포인트**: `https://oapi.koreaexim.go.kr/site/program/financial/exchangeJSON?authkey=…&searchdate=YYYYMMDD&data=AP01` (`ai/collector/fx_koreaexim.py`)
- **발급 절차**: https://www.koreaexim.go.kr → 오픈API → 환율 API → 인증키 신청(즉시 발급, 무료)
- **제약**: 302 리다이렉트와 세션 쿠키가 있어 쿠키를 유지하는 opener로 호출합니다. 응답 `RESULT`가 1이 아니면 실패로 봅니다. 코드는 하루 1,000회 한도로 계산하지만(새벽 체인 약 390회 + 소급 500회 상한), 실제 운영에서 그보다 훨씬 이른 시점에 `RESULT 4`(한도 초과)가 난 적이 있어 소급 구간을 좁혀 부르는 것이 안전합니다.

## 2-4. 한국은행 ECOS

- **용도**: 매크로 지표 중 금리(국고채 3년, 통계코드 `817Y002`). 간접 업종 매핑의 입력입니다.
- **엔드포인트**: `https://ecos.bok.or.kr/api/StatisticSearch/{key}/json/kr/1/{n}/817Y002/D/…` (`ai/collector/batch_daily.py`)
- **발급 절차**: https://ecos.bok.or.kr → 오픈API 서비스 → 인증키 신청(무료)
- **주의**: `PIPELINE_COLLECTOR_MOCK=1`(기본)이면 매크로를 목 데이터로 돌리므로 이 키가 없어도 새벽 체인이 돕니다. 0으로 바꾸면 ECOS·KIS·수출입은행 중 하나라도 0건일 때 체인이 멈춥니다.

## 2-5. 금융감독원 DART OpenAPI

- **용도**: 국내 종목 재무 지표 7종(PER·PBR·매출·영업이익·영업이익률·부채·현금흐름)의 원천. 매주 수요일 새벽 체인에서 수집.
- **엔드포인트** (`ai/collector/financial.py`)
  - `https://opendart.fss.or.kr/api/corpCode.xml` (고유번호 zip)
  - `https://opendart.fss.or.kr/api/fnlttSinglAcntAll.json` (재무제표)
  - `https://opendart.fss.or.kr/api/stockTotqySttus.json` (주식 총수)
- **발급 절차**: https://opendart.fss.or.kr → 인증키 신청/관리 → 즉시 발급(무료, 일 10,000건)
- **제약**: 호출 간 0.15초. 키 오류나 한도 초과면 zip 대신 XML 오류 본문이 옵니다.

## 2-6. SEC EDGAR

- **용도**: 미국 종목 재무(XBRL companyfacts)와 티커→CIK 매핑
- **엔드포인트**: `https://www.sec.gov/files/company_tickers.json`, `https://data.sec.gov/api/xbrl/companyfacts/CIK{10자리}.json`
- **가입 불필요.** 대신 SEC 정책상 `User-Agent: 팀명 (연락 이메일)` 헤더가 필수이고 비어 있으면 403입니다. `EDGAR_USER_AGENT`에 **실제 연락처**를 넣습니다. 초당 10건 이하 정책을 0.15초 간격으로 지킵니다.

## 2-7. GDELT GKG 2.1 (뉴스)

- **용도**: 미국·중국·일본·독일 및 영문 국내 경제 뉴스. 15분마다 새 파일을 폴링하고, 과거 구간 백필은 아카이브를 통째로 받습니다.
- **주소**: `http://data.gdeltproject.org/gdeltv2/masterfilelist.txt`, `http://data.gdeltproject.org/gdeltv2/{YYYYMMDDHHMMSS}.gkg.csv.zip` (+ `.translation.gkg.csv.zip`)
- **가입 불필요.** 공개 데이터. 90일 백필이 약 170GB이므로 디스크와 대역폭을 확인합니다(`BACKFILL_ARCHIVE_WORKERS` 기본 6).
- 차단 도메인 목록: `ai/filters/gdelt_domain_blacklist.txt`

## 2-8. 국내 RSS (뉴스)

`ai/filters/rss_feeds.csv`. 15분 폴링, 조건부 GET(ETag/Last-Modified). 키 없음.

| 매체 | URL |
| --- | --- |
| 머니투데이 | https://rss.mt.co.kr/mt_news.xml |
| 연합뉴스 경제 | https://www.yna.co.kr/rss/economy.xml |
| 연합뉴스 증권 | https://www.yna.co.kr/rss/market.xml |
| 뉴시스 경제 | https://newsis.com/RSS/economy.xml |
| 한국경제 경제 | https://www.hankyung.com/feed/economy |
| 한국경제 증권 | https://www.hankyung.com/feed/finance |

## 2-9. SSAFY GMS — LLM 프록시

- **용도**: 군집(토픽)마다 한국어 제목(40자 이내)·요약·근거 기사 ID 생성. `report-generate` 컨테이너만 호출합니다.
- **엔드포인트**: `GMS_BASE_URL=https://gms.ssafy.io/gmsapi`. 형식은 `{base}/{원 API 호스트}/{원 경로}`
  - Gemini: `{base}/generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`, 헤더 `x-goog-api-key`
  - Anthropic: `{base}/api.anthropic.com/v1/messages`, 헤더 `x-api-key`, `anthropic-version: 2023-06-01`
  - Body 최상위에 `model`이 있어야 크레딧이 정산됩니다. 그래서 Message Batches API와 프롬프트 캐싱은 통과하지 못합니다(`ai/report/run.py` 모듈 주석).
- **발급 절차**: https://gms.ssafy.io 에서 팀 키 발급(교육생 계정). 팀 키 총량 100,000 크레딧.
- **모델과 단가**: 기본 `gemini-2.5-flash-lite`(토픽당 약 1~2 크레딧). 모델을 바꿀 때는 무관한 기사 묶음에 "관련 기사 없음"으로 거부하는지 반드시 확인합니다 — `gpt-4.1-nano`는 없는 시황을 지어냈습니다.
- **격리**: 헌법 IV에 따라 backend·frontend·다른 ai 컨테이너에는 `GMS_KEY: ""`로 빈 값을 넣습니다. `scripts/check-llm-key-isolation.sh`가 CI에서 검사합니다.
- SDK를 쓰지 않고 표준 라이브러리 `urllib`로 호출합니다. 429는 지수 백오프+지터로 최대 5회 재시도.

## 2-10. HuggingFace Hub (임베딩 모델)

- `intfloat/multilingual-e5-small`을 `SentenceTransformer()` 첫 호출 때 받습니다. `HF_HOME=/models`(볼륨 `aimodels`)에 캐시되어 두 번째부터는 인터넷이 필요 없습니다.
- 가입·토큰 불필요(공개 모델). 폐쇄망이면 미리 받아 `/models`에 넣습니다.

## 2-11. Google Analytics 4 (프론트엔드)

- `frontend/src/components/shell/Analytics.tsx`가 `https://www.googletagmanager.com/gtag/js`를 로드합니다. 측정 ID는 `frontend/src/lib/analytics.ts`에 있는 공개 값입니다.
- 사용자가 동의 배너에서 허용한 뒤에만 로드하고, 프로덕션 빌드이거나 `NEXT_PUBLIC_ANALYTICS=1`일 때만 켜집니다.
- 폰트(Pretendard), 지형(world-atlas), 국기(flag-icons)는 CDN이 아니라 저장소에 포함되어 있습니다.

## 2-12. Let's Encrypt (TLS)

- `bash deploy/enable-https.sh pm|pma`가 certbot webroot 방식으로 발급합니다. 도메인은 SSAFY가 준 `j15e103.p.ssafy.io`, `j15e103a.p.ssafy.io`.
- 갱신 hook `deploy/reload-nginx-after-cert-renewal.sh`가 nginx를 reload합니다.

## 2-13. Jenkins가 쓰는 자격 증명 (Jenkins 관리 화면에 보관)

| Credentials ID | 종류 | 용도 |
| --- | --- | --- |
| `mattermost-webhook-url` | Secret text | CI/CD 결과 알림. 실패해도 빌드 결과에 영향 없음 |
| `server-b-host` | Secret text | pma 호스트 |
| `server-b-ssh-user` | Secret text | pma SSH 사용자 (`ubuntu`) |
| `server-b-ssh-key` | SSH private key | pma 배포 키 |
| GitLab 접속 | gitlab-branch-source 플러그인 설정 | `https://lab.ssafy.com/s15-bigdata-dist-sub1/S15P21E103.git` |

## 2-14. 관측 스택 (모두 자체 호스팅, 외부 가입 없음)

Prometheus·Pushgateway·Grafana·Loki·Alloy·exporter는 `full` 프로파일에 들어 있고 외부 SaaS를 쓰지 않습니다. Grafana만 Tailscale(`https://penguinmilk-pm.tail5efabd.ts.net:8443/`)로 사설망에 열려 있습니다. Tailscale은 pm 호스트에 직접 설치했고 저장소에 auth key는 없습니다.
