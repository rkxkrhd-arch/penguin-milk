// 펭귄밀크 CI — Jenkins Declarative Pipeline
// specs/008-platform/research.md R1, R2 및 contracts/ci-pipeline.md 기준.
//
// **pm(dev) 배포는 이 파일에 없다.** `Jenkinsfile.deploy`가 별도 잡으로 맡는다
// (S15P21E103-214). 아래 `abortPrevious: true`가 배포까지 끊고 있었기 때문이다 —
// 새 머지가 들어올 때마다 진행 중인 배포가 중간에 죽었고, `deploy-pm.sh`에는 트랩도
// post도 없어서 blue-green 전환만 끝난 상태나 상주 서비스 일부가 뜨지 않은 상태가
// 남았다. 검증은 최신 것만 남기면 되지만 배포는 시작한 것을 끝내야 하므로, 두 정책을
// 한 빌드에 담을 수 없다.
//
// main→pma 배포는 여기 그대로 둔다. 그쪽은 수동 승인(`input`)이 앞에 있어 연속 머지에
// 휩쓸리지 않고, 이번 변경의 대상도 아니다.

// Mattermost 알림 — 부가 기능이라 실패해도 이 빌드의 결과에 영향을 주면 안 된다.
// main의 pma 배포 스테이지(`deploy`)에 진입했으면 배포 메시지로, 아니면 CI 메시지로
// 보낸다. pm 배포 결과는 별도 파이프라인인 Jenkinsfile.deploy가 알린다.
def notifyMattermost() {
    def result = currentBuild.currentResult
    try {
        def isDeploy = (env.DEPLOY_STAGE_ENTERED == 'true')
        // detect changes가 이미 계산해 둔 검증 커밋을 그대로 쓴다 — 새로 계산하지 않는다.
        def shortSha = env.CI_SHA ? env.CI_SHA.take(8) : (env.GIT_COMMIT ? env.GIT_COMMIT.take(8) : '')
        def branch = env.BRANCH_NAME ?: ''

        def lines = []
        if (isDeploy) {
            lines << (result == 'SUCCESS' ? '🚀 **[Penguin Milk] 배포 성공**' : '🔥 **[Penguin Milk] 배포 실패**')
            lines << ''
            lines << 'Environment: pma'
            lines << "Build: #${env.BUILD_NUMBER}"
            if (shortSha) { lines << "Commit: `${shortSha}`" }
            lines << ''
            lines << (result == 'SUCCESS' ? '배포가 정상적으로 완료되었습니다.' : '배포 중 오류가 발생했습니다.')
        } else {
            lines << (result == 'SUCCESS' ? '✅ **[Penguin Milk] CI 성공**' : '❌ **[Penguin Milk] CI 실패**')
            lines << ''
            lines << "Build: #${env.BUILD_NUMBER}"
            if (branch) { lines << "Branch: ${branch}" }
            if (shortSha) { lines << "Commit: `${shortSha}`" }
            lines << ''
            lines << (result == 'SUCCESS' ? '빌드·테스트 검증이 완료되었습니다.' : 'CI 검증 중 오류가 발생했습니다.')
        }
        lines << ''
        lines << "[Jenkins 확인](${env.BUILD_URL})"

        // groovy.json 대신 String.replace로 직접 이스케이프한다 — CPS 샌드박스 승인 없이 돌아가야 한다.
        def escaped = lines.join('\n')
            .replace('\\', '\\\\')
            .replace('"', '\\"')
            .replace('\n', '\\n')
        def payload = '{"text":"' + escaped + '"}'

        writeFile file: 'mattermost-payload.json', text: payload
        withCredentials([string(credentialsId: 'mattermost-webhook-url', variable: 'MATTERMOST_WEBHOOK_URL')]) {
            def curlStatus = sh(
                script: '''
                    curl -sS --fail --connect-timeout 5 --max-time 10 \
                        -H "Content-Type: application/json" \
                        -d @mattermost-payload.json \
                        "$MATTERMOST_WEBHOOK_URL" >/dev/null
                ''',
                returnStatus: true
            )
            if (curlStatus != 0) {
                echo "WARNING: Mattermost notification failed (curl exit ${curlStatus})"
            }
        }
    } catch (Exception e) {
        echo "WARNING: Mattermost notification failed: ${e.message}"
    }
}

pipeline {
    // 검증한 checkout과 빌드 산출물을 같은 workspace에서 사용한다.
    // stage별 agent는 연속 빌드 경계에서 workspace가 @2로 갈라질 수 있다.
    agent { label 'built-in' }

    options {
        skipDefaultCheckout(true)
        disableConcurrentBuilds(abortPrevious: true)
        buildDiscarder(logRotator(numToKeepStr: '20'))
        timestamps()
    }

    stages {
        stage('detect changes') {
            steps {
                deleteDir()
                script {
                    // 이 빌드가 검증하는 커밋이다. 성공하면 이 값을 배포 후보로 기록한다
                    // (아래 post 블록). 배포 잡이 `origin/dev`의 HEAD를 그대로 쓰면
                    // 아직 검증되지 않았거나 실패한 커밋이 서버로 가므로, 검증한 커밋을
                    // 이름으로 남기는 것이 배포 잡과의 유일한 접점이다.
                    env.CI_SHA = checkout(scm).GIT_COMMIT
                }
                sh 'sh scripts/ci/detect-changes.sh > .ci-changes.env'
                script {
                    def readChangeFlag = { name ->
                        sh(
                            script: "sed -n 's/^${name}=//p' .ci-changes.env",
                            returnStdout: true
                        ).trim()
                    }

                    env.BACKEND_CHANGED = readChangeFlag('BACKEND_CHANGED')
                    env.FRONTEND_CHANGED = readChangeFlag('FRONTEND_CHANGED')
                    env.AI_CHANGED = readChangeFlag('AI_CHANGED')
                    env.DATA_CHANGED = readChangeFlag('DATA_CHANGED')
                    env.PLATFORM_CHANGED = readChangeFlag('PLATFORM_CHANGED')
                    env.OBSERVABILITY_CHANGED = readChangeFlag('OBSERVABILITY_CHANGED')
                    env.APP_CHANGED = readChangeFlag('APP_CHANGED')
                    env.CORE_CHANGED = readChangeFlag('CORE_CHANGED')
                    // 프론트엔드 테스트 범위 — none·related·full 중 하나다(S15P21E103-229).
                    env.FRONTEND_TEST_SCOPE = readChangeFlag('FRONTEND_TEST_SCOPE')
                    env.FRONTEND_RELATED_COUNT = readChangeFlag('FRONTEND_RELATED_COUNT')

                    echo "backend=${env.BACKEND_CHANGED}, frontend=${env.FRONTEND_CHANGED}, " +
                         "ai=${env.AI_CHANGED}, data=${env.DATA_CHANGED}, platform=${env.PLATFORM_CHANGED}, " +
                         "observability=${env.OBSERVABILITY_CHANGED}, core=${env.CORE_CHANGED}"
                    echo "frontend test scope=${env.FRONTEND_TEST_SCOPE} " +
                         "(related ${env.FRONTEND_RELATED_COUNT}개)"
                }
            }
        }

        stage('build') {
            steps {
                script {
                    // 산출물을 아카이브하지 않는다(S15P21E103-194·214). 파이프라인 안에서
                    // 이것을 받아 쓰는 곳이 없다 — 배포는 `git archive`로 릴리스를 만들고
                    // 이미지는 Dockerfile이 컨텍스트에서 직접 짓는다. 레포 전체에
                    // `copyArtifacts`도 `unarchive`도 없다. jar 하나가 94MB이고
                    // `fingerprint: true`가 그 MD5까지 계산해 `jenkins_home`에 20빌드를
                    // 남기고 있었다.
                    if (env.BACKEND_CHANGED == 'true') {
                        dir('backend') {
                            sh 'sh gradlew bootJar --no-daemon'
                        }
                    } else {
                        echo 'backend 변경 없음 — build 생략'
                    }

                    if (env.FRONTEND_CHANGED == 'true') {
                        dir('frontend') {
                            // Node와 pnpm 버전은 infra/jenkins/Dockerfile에 고정한다.
                            // 파이프라인 실행 중 전역 설치하면 jenkins 사용자 권한으로 실패한다.
                            sh 'pnpm install --frozen-lockfile'
                            sh 'pnpm build'
                        }
                        // `.next/**` 아카이브도 같은 이유로 뺐다. 여기에는 `.next/cache`가
                        // 통째로 들어 있어 파일 수가 특히 많았다(S15P21E103-194).
                    } else {
                        echo 'frontend 변경 없음 — build 생략'
                    }

                    if (env.AI_CHANGED == 'true') {
                        sh '''
                            if docker compose --profile data config --services | grep -qx ai-batch; then
                                # ai/Dockerfile 하나를 일곱 서비스가 공유한다 — ai-batch ·
                                # collector-batch · collector-news-gdelt · collector-news-rss ·
                                # collector-price · collector-fx 여섯이 그 Dockerfile을 쓰고,
                                # report-generate는 report/Dockerfile을 쓰지만 빌드 컨텍스트가
                                # 같은 `./ai`다.
                                #
                                # **한꺼번에 넘기면 뒤쪽 레이어의 캐시를 서로 못 본다.** compose는
                                # 인자로 받은 것을 동시에 짓는다. 그래서 캐시에 이미 있는 앞쪽
                                # 단계까지는 일곱이 같은 레이어로 모이지만, 캐시에 없는 첫 단계부터는
                                # 아무도 아직 커밋하지 않았으므로 일곱이 각자 컨테이너를 띄워
                                # 자기 레이어를 만든다.
                                #
                                # dev #56(ai=true) 실측. Step 1~5(FROM · WORKDIR ·
                                # COPY requirements.txt · RUN pip install · COPY . .)는 여섯 모두
                                # `Using cache`로 06:58:45에 같은 이미지 6868ab36873c까지 모였다.
                                # 그 뒤가 이렇게 갈라졌다 —
                                #   Step 6 ENV   06:59:53 `Running in` 6개 → 07:00:24 (32초)
                                #   Step 7 CMD   07:00:25 `Running in` 7개 → 07:01:12 (47초)
                                #   Step 8 LABEL 07:01:12          → 07:01:49 (37초)
                                # 여섯이 서로 다른 이미지 ID로 끝났다(2d9e7c146700 · 1e2f4e7278c4 ·
                                # 2dd67dfe557a · 1adb2fa68c26 · a98d12689d04 · 18e613773778).
                                # 같은 Dockerfile · 같은 컨텍스트인데도 그렇다. 만드는 것이 ENV와
                                # CMD와 LABEL뿐인데 여섯 묶음이 188초를 썼다.
                                #
                                # 같은 로그의 deploy 스테이지가 대조군이다. 상주 루프는 서비스마다
                                # 따로 부르는데(S15P21E103-200), 거기서는 여섯이 전부 같은 이미지
                                # ID bb5b34fdcfb3로 나왔다 — 앞이 만든 것을 뒤가 그대로 쓴 것이다.
                                #
                                # 그래서 대표 하나를 먼저 짓고 나머지를 뒤에 둔다. 2차 묶음은
                                # 동시에 돌아도 1차가 커밋해 둔 레이어를 보므로 전부 캐시에 맞는다.
                                # 2026-09-09 pm 재현 실측(레거시 빌더, 여섯 서비스, `ai/`에 한 줄을
                                # 바꿔 `COPY . .` 이후를 무효화한 같은 출발점):
                                #   한꺼번에   60.7초 · `Running in` 18개 · 이미지 ID 6개
                                #   대표 먼저  33.3초 · `Running in`  3개 · 여섯 다 48344b1e377d
                                #
                                # report-generate를 2차에 함께 둔다. 이 이미지는 torch가 없는
                                # 별개 계보라 캐시를 공유하지 않지만, 1차와 겹치지 않게 두는 것만으로
                                # 이득이 있다 — #56에서 이것이 338초를 썼고 그 대부분이 여섯과
                                # 겹친 구간의 ENV·CMD·LABEL이었다(07:00:24 → 07:04:19).
                                # 헌법 IV의 키 격리는 이미지가 아니라 서비스별 `environment`가
                                # 지키므로 순서를 바꿔도 경계는 그대로다.
                                #
                                # 기각한 두 방안(둘 다 pm에서 실측):
                                #  · 여섯에 같은 `image:`를 주는 방안(spark-client 방식) — compose는
                                #    여섯 번 그대로 짓고 태그만 덮어쓴다. 빌드 횟수가 줄지 않는다.
                                #  · `build:`를 한 서비스에만 두는 방안 — 빌드는 1회가 되지만
                                #    `docker compose build collector-fx`가 "No services to build"가 되고,
                                #    이미지가 없는 상태의 `up`은 레지스트리 pull을 시도해
                                #    `pull access denied`로 죽는다. 로컬 개발과 첫 배포가 깨진다.
                                #
                                # stream-realtime은 여기서 짓지 않는다: 빌드 컨텍스트가 infra/stream-realtime이고
                                # AI_CHANGED가 아니라 DATA_CHANGED에 걸리며, deploy-pm.sh의 상주 루프가 --build로 짓는다.
                                docker compose --profile data build ai-batch
                                docker compose --profile data build \
                                    report-generate collector-batch \
                                    collector-news-gdelt collector-news-rss \
                                    collector-price collector-fx
                                if docker compose --profile data config --services | grep -qx scheduler; then
                                    docker compose --profile data build scheduler
                                fi
                            else
                                echo "AI 소스/서비스가 아직 이 브랜치에 없음 — 병합 후 자동 빌드됨"
                            fi
                        '''
                    } else {
                        echo 'AI 변경 없음 — build 생략'
                    }
                }
            }
        }

        stage('test') {
            steps {
                script {
                    if (env.BACKEND_CHANGED == 'true') {
                        dir('backend') {
                            // check가 Testcontainers 테스트와 verifySchemaSync를 모두 포함한다.
                            sh 'sh gradlew check --no-daemon'
                        }
                    } else {
                        echo 'backend 변경 없음 — test 생략'
                    }

                    if (env.FRONTEND_CHANGED == 'true') {
                        // 무엇을 돌릴지는 `detect-changes.sh`가 정하고 실행은
                        // `run-frontend-tests.sh`가 맡는다(S15P21E103-229). 종전에는
                        // `frontend/` 아래 무엇이 바뀌든 vitest 76파일을 전부 돌려서,
                        // favicon과 layout.tsx만 바뀐 dev #96이 474초를 썼다.
                        //
                        // **main에서는 범위를 보지 않고 전부 돌린다.** dev로 들어온 머지는
                        // 각자 선택 검증을 통과했지만, 그 조각들이 합쳐진 상태를 전체로
                        // 확인한 적은 없다. main은 pma 배포 직전이고 dev→main 머지는
                        // 빈도가 낮으므로, 그 확인을 여기서 한 번 한다.
                        //
                        // 플래그가 비어 있으면 full로 떨어진다. 이 파일과
                        // `detect-changes.sh`의 버전이 어긋나는 순간(예: 오래된 브랜치)에도
                        // 검증이 조용히 생략되지 않아야 한다.
                        def scope = 'full'
                        if (env.BRANCH_NAME != 'main' && env.FRONTEND_TEST_SCOPE) {
                            scope = env.FRONTEND_TEST_SCOPE
                        }
                        // 셸 인자로 넘기기 전에 아는 값인지 확인한다. 플래그 파일이
                        // 망가졌을 때 그 내용이 그대로 명령줄에 들어가지 않게 한다.
                        if (!(scope in ['none', 'related', 'full'])) {
                            error("알 수 없는 frontend 검증 범위: ${scope}")
                        }
                        echo "frontend 검증 범위: ${scope} (브랜치 ${env.BRANCH_NAME})"
                        sh "sh scripts/ci/run-frontend-tests.sh ${scope}"
                    } else {
                        echo 'frontend 변경 없음 — test/lint 생략'
                    }

                    if (env.AI_CHANGED == 'true') {
                        // 007 파이썬 테스트 319개(NF-01 산식 대조 포함). 마운트·entrypoint·
                        // 환경 변수 처리 이유는 스크립트 주석에 있다.
                        //
                        // 이 두 값을 주지 않으면 compose 프로젝트 이름이 workspace 디렉터리
                        // 이름에서 나온다. 연속 빌드로 workspace가 갈리는 순간(2026-09-04 #95:
                        // `penguinmilk_dev` → `penguinmilk_dev_2`) 처음 보는 프로젝트가 되어
                        // 네트워크를 **새로 만들려 하고**, docker-compose.yml이 못박은 기본
                        // 서브넷 172.18.0.0/16이 pm 상시 스택(`s15p21e103_default` — Jenkins는
                        // docker.sock을 물고 같은 데몬을 쓴다)과 겹쳐
                        // `Pool overlaps with other one on this address space`로 죽는다.
                        // 그때까지 통과한 것은 `penguinmilk_dev_default`가 이미 있어 생성이
                        // 아니라 재사용이었기 때문이다 — 서브넷 검사를 다시 받지 않는다.
                        //
                        // 그래서 프로젝트 이름을 workspace에서 떼어 고정한다. 네트워크는 한 번만
                        // 만들어지고 그 뒤로는 workspace가 몇 번 갈리든 같은 것을 재사용한다.
                        // `aimodels`(임베딩 모델 캐시) 볼륨이 빌드마다 살아남는 것도 같은 이유다.
                        // 빌드마다 다른 이름을 주면 매번 새 네트워크를 만들다 언젠가 또 겹치고,
                        // 캐시도 매번 버린다.
                        //
                        // 서브넷은 쓰이는 대역을 모두 피한다: 172.17(docker0) ·
                        // 172.18(pm 상시·Spark/Hadoop) · 172.26(pm 사설망, infra/firewall) ·
                        // 172.28(아래 verify) · 172.17.0.0/12(Docker가 자동 할당에 쓰는 풀).
                        //
                        // verify와 마찬가지로 stage 밖으로 새게 두면 안 된다 — `deploy pm`까지
                        // 따라가면 pm 상시 스택을 이 이름과 서브넷으로 재구성하려 든다.
                        // 이미지는 build stage가 workspace 이름으로 만들어 두었으므로 여기서
                        // 한 번 더 태그된다. 레이어는 전부 캐시라 몇 초다.
                        withEnv([
                            'COMPOSE_PROJECT_NAME=penguinmilk-aitest',
                            'COMPOSE_SUBNET=10.201.0.0/16'
                        ]) {
                            sh 'sh scripts/ci/run-ai-tests.sh'
                        }
                    } else {
                        echo 'AI 변경 없음 — 파이썬 테스트 생략'
                    }
                }
            }
            post {
                always {
                    junit testResults: 'backend/build/test-results/test/*.xml,ai-test-results.xml', allowEmptyResults: true
                }
            }
        }

        stage('lint') {
            steps {
                sh 'sh scripts/check-image-tags.sh'
                // FR-011 · 헌법 IV — 언어 모델 키가 report-generate 밖에 있으면 실패시킨다.
                // 007의 소스 테스트가 못 잡는 구멍이다: compose가 키를 주입하면
                // 소스는 깨끗한데 컨테이너에는 키가 들어간다(2026-09-03 pm 실측).
                sh 'sh scripts/check-llm-key-isolation.sh compose'
                // R-10 — 목 seed가 서버에 켜지면 R__004의 TRUNCATE가 운영 데이터를
                // 지운다. 2026-09-08에 실제로 그렇게 됐다(S15P21E103-172). 막는 것은
                // compose.pm.yml의 오버라이드 두 줄인데 지워도 로컬에서는 조용하다.
                sh 'sh scripts/check-seed-profile.sh'
                // 009 T015 — 백필은 90시간 돈다. 그동안 배포가 컨테이너를 재생성하면
                // 같이 죽는다(2026-09-08 · 09-14에 실제로). 별도 프로젝트로 띄운 사본이
                // 그것을 막는데, COMPOSE_FILE에 끼어들거나 프로젝트 이름이 같아지면
                // 격리가 조용히 사라진다 — 다음 백필이 죽고 나서야 안다.
                sh 'sh scripts/check-backfill-isolation.sh'
                // 007 S15P21E103-248 — 임계를 `_env()`로 읽게 만들어 두고 compose가
                // 넘기지 않으면 `.env`에 무엇을 적든 늘 기본값이 쓰인다. 오류도 경고도
                // 없어서, 2026-09-15에 오매핑을 줄이려 임계를 올렸는데 안 먹었다.
                sh 'sh scripts/check-tunable-thresholds.sh'
                sh 'docker compose --profile core config --quiet'
                sh 'docker compose --profile data config --quiet'
            }
        }

        stage('verify') {
            // FR-016: dev 머지에서 core를 기동 검사한다. **core 런타임에 닿는 변경일
            // 때만 돈다**(S15P21E103-214). 종전에는 `branch 'dev'` 하나만 보고 변경
            // 내용을 보지 않아, 문서 한 줄만 고친 머지도 core 일곱 컨테이너를 짓고
            // 띄웠다 — dev #20에서 이 스테이지가 431.9초였다.
            //
            // 판정은 `CORE_CHANGED`가 한다(`scripts/ci/detect-changes.sh`). 그 플래그의
            // 근거는 "이 변경이 core 프로파일의 build·기동·health를 깨뜨릴 수 있는가"
            // 하나이고, ai·data·관측은 `data`·`full` 프로파일에만 있어 제외된다.
            // 기준 커밋을 못 찾으면 전체가 켜지므로 안전한 쪽으로 기운다.
            when {
                allOf {
                    branch 'dev'
                    expression { env.CORE_CHANGED == 'true' }
                }
            }
            environment {
                // CI 임시 Compose에만 적용한다. pm 배포까지 누출되면 상시 네트워크와
                // 공개 포트를 재구성하려 하므로 pipeline 전역에 두지 않는다.
                CI_COMPOSE_PROJECT = "penguinmilk-ci-${BUILD_NUMBER}"
                COMPOSE_SUBNET = '172.28.0.0/16'
                POSTGRES_PUBLISHED_PORT = '25432'
                REDIS_PUBLISHED_PORT = '26379'
                BACKEND_BLUE_PUBLISHED_PORT = '28080'
                BACKEND_GREEN_PUBLISHED_PORT = '28081'
                FRONTEND_PUBLISHED_PORT = '23000'
                HTTP_PUBLISHED_PORT = '28000'
                HTTPS_PUBLISHED_PORT = '28443'
            }
            steps {
                sh '''
                    docker compose -p "$CI_COMPOSE_PROJECT" --profile core up -d --build

                    for i in $(seq 1 30); do
                        if curl -fsS "http://host.docker.internal:${HTTP_PUBLISHED_PORT}/health" >/dev/null; then
                            echo "core 기동검사 통과"
                            exit 0
                        fi
                        if [ "$i" -eq 30 ]; then
                            echo "core 기동검사 실패 — 90초 동안 /health 미응답" >&2
                            docker compose -p "$CI_COMPOSE_PROJECT" ps
                            exit 1
                        fi
                        sleep 3
                    done
                '''
            }
            post {
                // `up -d`가 의존 서비스의 unhealthy로 죽으면 위 curl 루프에 닿지 못해
                // `ps`도 로그도 남지 않는다 — 2026-09-08 실패에서 컨테이너가 이미 지워진 뒤에야
                // 그 사실을 알았다. 느려서 죽은 것인지 정말로 죽은 것인지는 백엔드 로그로만 갈린다.
                // 선언형 post는 always를 failure보다 먼저 돌리므로, down은 맨 마지막에 도는
                // cleanup에 둔다. always에 두면 로그를 뜨기 전에 컨테이너가 사라진다.
                failure {
                    sh '''
                        docker compose -p "$CI_COMPOSE_PROJECT" --profile core ps || true
                        docker compose -p "$CI_COMPOSE_PROJECT" --profile core logs --no-color --tail=200 backend-blue backend-green || true
                    '''
                }
                cleanup {
                    sh 'docker compose -p "$CI_COMPOSE_PROJECT" --profile core down --volumes --remove-orphans'
                }
            }
        }

        // `deploy pm` 스테이지는 여기에 있었다. `Jenkinsfile.deploy`로 옮겼다
        // (S15P21E103-214). 이 파일 맨 위 주석에 이유를 적어 두었다.

        // main→pma는 specs/008-platform T029대로 수동 승인 뒤에만 실행한다.
        stage('deploy') {
            when {
                beforeInput true
                allOf {
                    branch 'main'
                    expression { env.APP_CHANGED == 'true' }
                }
            }
            input {
                message 'pma에 변경된 서비스만 배포할까요?'
                ok '배포'
            }
            environment {
                PMA_DEPLOY_ROOT = '/home/ubuntu/penguinmilk-deploy'
            }
            steps {
                script {
                    env.DEPLOY_STAGE_ENTERED = 'true'
                }
                withCredentials([
                    string(credentialsId: 'server-b-host', variable: 'PMA_HOST'),
                    string(credentialsId: 'server-b-ssh-user', variable: 'PMA_USER'),
                    sshUserPrivateKey(credentialsId: 'server-b-ssh-key', keyFileVariable: 'PMA_KEY')
                ]) {
                    // pm과 달리 pma에는 레포도 Jenkins도 없다. 검증된 커밋을 git archive로
                    // 스트리밍해 넣고, 배포 판단은 pma에서 도는 deploy-pma.sh에 맡긴다.
                    // 자격증명은 Groovy 문자열이 아니라 셸 변수로만 다룬다(로그 노출 방지).
                    sh '''
                        set -eu

                        SSH_OPTS="-i $PMA_KEY -o StrictHostKeyChecking=accept-new -o BatchMode=yes"
                        TARGET="$PMA_USER@$PMA_HOST"
                        RELEASE_DIR="$PMA_DEPLOY_ROOT/releases/$GIT_COMMIT"

                        # 릴리스 디렉터리는 커밋 SHA로 갈린다 — 재전송은 같은 내용을 덮어쓰는 것이라 안전하다.
                        if ssh $SSH_OPTS "$TARGET" "test -f '$RELEASE_DIR/.release-complete'"; then
                            echo "이미 전송된 릴리스: $GIT_COMMIT"
                        else
                            ssh $SSH_OPTS "$TARGET" "mkdir -p '$RELEASE_DIR'"
                            git archive "$GIT_COMMIT" | ssh $SSH_OPTS "$TARGET" "tar -x -C '$RELEASE_DIR'"
                            ssh $SSH_OPTS "$TARGET" "printf '%s\\n' '$GIT_COMMIT' > '$RELEASE_DIR/.release-complete'"
                        fi

                        ssh $SSH_OPTS "$TARGET" "cd '$RELEASE_DIR' && GIT_COMMIT='$GIT_COMMIT' PMA_DEPLOY_ROOT='$PMA_DEPLOY_ROOT' BACKEND_CHANGED='$BACKEND_CHANGED' FRONTEND_CHANGED='$FRONTEND_CHANGED' PLATFORM_CHANGED='$PLATFORM_CHANGED' bash deploy/deploy-pma.sh"
                    '''
                }
            }
        }
    }

    post {
        success {
            script {
                notifyMattermost()

                // dev만이다. main은 pma 배포 스테이지가 따로 있고 pm과 무관하다.
                if (env.BRANCH_NAME == 'dev') {
                    try {
                        // ① 이 커밋이 배포해도 되는 커밋임을 기록한다. `post { success }`
                        //    이므로 FAILURE·ABORTED·NOT_BUILT는 여기 닿지 못한다 —
                        //    검증에 실패한 커밋이 배포 후보가 되는 경로가 없다.
                        sh "sh scripts/ci/cd-state.sh record-success '${env.CI_SHA}'"

                        // ② 배칭 창을 연다. 이미 열려 있으면 남은 시간만 돌려준다.
                        //    창은 **연장되지 않는다** — 첫 요청 시점부터 5분이다.
                        def waitSeconds = sh(
                            script: 'sh scripts/ci/cd-state.sh open-window',
                            returnStdout: true
                        ).trim() as Integer

                        // ③ 배포 잡을 깨워 둔다. `wait: false`라 CI는 배칭도 배포도
                        //    기다리지 않고 여기서 끝난다.
                        //
                        //    `quietPeriod`에 남은 시간을 넘기는 것이 요점이다. Jenkins가
                        //    같은 잡의 대기 항목을 만났을 때 **먼저 잡힌 실행 예정 시각을
                        //    유지하는지 뒤엣것으로 미루는지**를 이 환경에서 실측하지
                        //    못했는데, 어느 쪽이든 결과가 같아진다. 모든 요청이 같은
                        //    마감 시각을 가리키도록 남은 초를 계산해 넘기기 때문이다.
                        //    22:30에 창이 열렸으면 22:31의 요청은 240초를, 22:33의 요청은
                        //    120초를 넘긴다. 셋 다 22:35다.
                        build job: '/penguinmilk-deploy-dev',
                              wait: false,
                              quietPeriod: waitSeconds

                        echo "pm 배포를 요청했다 — ${waitSeconds}초 뒤 배칭 창이 닫힌다."
                    } catch (err) {
                        // 배포 요청에 실패해도 CI는 SUCCESS로 남긴다. 여기서 실패시키면
                        // `GIT_PREVIOUS_SUCCESSFUL_COMMIT`이 전진하지 못해 다음 빌드의
                        // 변경 범위가 누적되고, 그것이 이 파이프라인을 무겁게 만드는
                        // 바로 그 악순환이다. 검증 결과와 배포 예약은 별개다.
                        //
                        // ①이 이미 SHA를 남겼으므로 다음 머지의 요청이 이 커밋까지 함께
                        // 배포한다. 즉 한 번의 요청 실패는 다음 머지에서 저절로 복구된다.
                        currentBuild.description = 'CI 통과 · pm 배포 요청 실패 — 로그 확인'
                        echo "pm 배포 요청에 실패했다: ${err}"
                        echo '''배포 잡(penguinmilk-deploy-dev)이 아직 없거나 이름이 다를 수 있다.
CI 결과는 SUCCESS로 둔다 — 코드 검증은 끝났고 배포 예약만 실패했다.
다음 dev 머지가 이 커밋까지 함께 배포한다.'''
                    }
                }
            }
        }
        failure {
            script {
                notifyMattermost()
            }
        }
    }
}
