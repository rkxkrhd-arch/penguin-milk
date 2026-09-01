// 펭귄밀크 CI/CD — Jenkins Declarative Pipeline
// specs/008-platform/research.md R1, R2 및 contracts/ci-pipeline.md 기준.

pipeline {
    // 검증한 checkout과 빌드 산출물을 배포까지 같은 workspace에서 사용한다.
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
                checkout scm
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
                    env.APP_CHANGED = readChangeFlag('APP_CHANGED')

                    echo "backend=${env.BACKEND_CHANGED}, frontend=${env.FRONTEND_CHANGED}, " +
                         "ai=${env.AI_CHANGED}, data=${env.DATA_CHANGED}, platform=${env.PLATFORM_CHANGED}"
                }
            }
        }

        stage('build') {
            steps {
                script {
                    if (env.BACKEND_CHANGED == 'true') {
                        dir('backend') {
                            sh 'sh gradlew bootJar --no-daemon'
                        }
                        archiveArtifacts artifacts: 'backend/build/libs/*.jar', fingerprint: true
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
                        // Next.js 산출물은 .next/ 다(Vite의 dist/가 아니다).
                        archiveArtifacts artifacts: 'frontend/.next/**', fingerprint: true
                    } else {
                        echo 'frontend 변경 없음 — build 생략'
                    }

                    if (env.AI_CHANGED == 'true') {
                        sh '''
                            if docker compose --profile data config --services | grep -qx ai-batch; then
                                docker compose --profile data build \
                                    ai-batch report-generate collector-stream collector-batch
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
                        dir('frontend') {
                            sh '''
                                if node -e "const p=require('./package.json'); process.exit(p.scripts?.test ? 0 : 1)"; then
                                    pnpm test
                                else
                                    echo "frontend test 스크립트 없음 — US3 컴포넌트 테스트(T058)에서 추가 예정"
                                fi

                                if node -e "const p=require('./package.json'); process.exit(p.scripts?.lint ? 0 : 1)"; then
                                    pnpm lint
                                else
                                    echo "frontend lint 스크립트 없음 — US3(T058)에서 추가 예정"
                                fi
                            '''
                        }
                    } else {
                        echo 'frontend 변경 없음 — test/lint 생략'
                    }

                    if (env.AI_CHANGED == 'true') {
                        echo 'AI Python 테스트는 아직 없음 — 현재 게이트는 컨테이너 이미지 빌드 성공'
                    }
                }
            }
            post {
                always {
                    junit testResults: 'backend/build/test-results/test/*.xml', allowEmptyResults: true
                }
            }
        }

        stage('lint') {
            steps {
                sh 'sh scripts/check-image-tags.sh'
                sh 'docker compose --profile core config --quiet'
                sh 'docker compose --profile data config --quiet'
            }
        }

        stage('verify') {
            // FR-016: 변경 경로와 무관하게 모든 dev 머지에서 core를 기동 검사한다.
            when { branch 'dev' }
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
                always {
                    sh 'docker compose -p "$CI_COMPOSE_PROJECT" --profile core down --volumes --remove-orphans'
                }
            }
        }

        stage('deploy pm') {
            when {
                allOf {
                    branch 'dev'
                    expression { env.APP_CHANGED == 'true' }
                }
            }
            environment {
                // Jenkins는 컨테이너 안에서 실행되므로 localhost는 pm 호스트가 아니다.
                // Jenkins Compose의 host-gateway 별칭을 통해 pm 공개 Nginx를 검증한다.
                PM_HTTP_BASE_URL = 'http://host.docker.internal'
            }
            steps {
                sh 'bash deploy/deploy-pm.sh'
            }
        }

        // main→pma는 specs/008-platform T029대로 수동 승인 뒤에만 실행한다.
        stage('deploy') {
            when {
                beforeInput true
                branch 'main'
            }
            input {
                message 'pma에 변경된 서비스만 배포할까요?'
                ok '배포'
            }
            steps {
                error 'T029 미완료: pma 배포 기반과 Jenkins Credentials를 먼저 구성하세요.'
            }
        }
    }
}
