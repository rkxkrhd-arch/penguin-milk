// 펭귄밀크 CI/CD — Jenkins Declarative Pipeline (S15P21E103-16)
//
// GitLab CI 폐기(2026-08-28) 후 Jenkins로 전환. 스테이지 구성은 폐기된
// .gitlab-ci.yml과 동일하게 유지한다 — 도구만 바뀌었지 워크플로는 그대로.
// 참고: research.md R1(파이프라인 구조), contracts/ci-pipeline.md, runbook/ci-cd-status.md

pipeline {
    agent none

    stages {
        stage('build') {
            parallel {
                stage('backend:build') {
                    agent { docker { image 'gradle:8.10.2-jdk21' } }
                    steps {
                        dir('backend') {
                            sh 'gradle bootJar --no-daemon'
                        }
                        archiveArtifacts artifacts: 'backend/build/libs/*.jar', fingerprint: true
                    }
                }
                stage('frontend:build') {
                    agent { docker { image 'node:20.17.0-alpine' } }
                    steps {
                        dir('frontend') {
                            sh 'npm install && npm run build'
                        }
                        archiveArtifacts artifacts: 'frontend/dist/**', fingerprint: true
                    }
                }
            }
        }

        stage('test') {
            parallel {
                stage('backend:test') {
                    agent { docker { image 'gradle:8.10.2-jdk21' } }
                    steps {
                        // 아직 테스트 코드 없음(스텁 단계) — 001부터 테스트가 생기면 이 스테이지가
                        // 그대로 검증을 시작한다. NF-01(환율 일관성) 테스트가 추가되면 catchError를 뗀다.
                        catchError(buildResult: null, stageResult: 'UNSTABLE') {
                            dir('backend') {
                                sh 'gradle test --no-daemon'
                            }
                        }
                    }
                }
                stage('frontend:lint') {
                    agent { docker { image 'node:20.17.0-alpine' } }
                    steps {
                        // 아직 eslint 설정 없음(스텁 단계) — 프론트 스토리 진행되며 채워진다.
                        catchError(buildResult: null, stageResult: 'UNSTABLE') {
                            dir('frontend') {
                                sh 'npm install && npx eslint .'
                            }
                        }
                    }
                }
            }
        }

        stage('lint') {
            agent { docker { image 'alpine:3.20' } }
            steps {
                sh '''
                    set -eu
                    FAIL=0

                    if grep -RIn ':latest' docker-compose.yml backend/Dockerfile frontend/Dockerfile 2>/dev/null; then
                        echo "latest 태그 발견 — FR-003 위반" >&2
                        FAIL=1
                    fi

                    # 메이저(.마이너)만 고정된 경우 탐지 — 뒤에 점+숫자가 더 있으면(16.15, 1.27.5) 제외.
                    if grep -RInE 'postgres:16([^.0-9]|$)' docker-compose.yml 2>/dev/null; then
                        echo "postgres 이미지가 패치 버전 없이 고정돼 있습니다 — FR-003 위반" >&2
                        FAIL=1
                    fi
                    if grep -RInE 'redis:7([^.0-9]|$)' docker-compose.yml 2>/dev/null; then
                        echo "redis 이미지가 패치 버전 없이 고정돼 있습니다 — FR-003 위반" >&2
                        FAIL=1
                    fi
                    if grep -RInE 'nginx:1\\.27([^.0-9]|$)' docker-compose.yml 2>/dev/null; then
                        echo "nginx 이미지가 패치 버전 없이 고정돼 있습니다 — FR-003 위반" >&2
                        FAIL=1
                    fi
                    # data 프로파일 이미지(research.md R3·R5) — 추가되는 즉시 같은 규칙 적용.
                    if grep -RInE 'apache/kafka:3\\.9([^.0-9]|$)' docker-compose.yml 2>/dev/null; then
                        echo "kafka 이미지가 패치 버전 없이 고정돼 있습니다 — FR-003 위반" >&2
                        FAIL=1
                    fi
                    if grep -RInE 'apache/hadoop:3\\.4([^.0-9]|$)' docker-compose.yml 2>/dev/null; then
                        echo "hadoop 이미지가 패치 버전 없이 고정돼 있습니다 — FR-003 위반" >&2
                        FAIL=1
                    fi
                    if grep -RInE 'apache/spark:3\\.5-' docker-compose.yml 2>/dev/null; then
                        echo "spark 이미지가 패치 버전 없이 고정돼 있습니다 — FR-003 위반" >&2
                        FAIL=1
                    fi

                    for old in 'gradle:8.10-jdk21' 'eclipse-temurin:21-jre-jammy' 'node:20.17-alpine' 'nginx:1.27-alpine'; do
                        if grep -RFn -- "$old" backend/Dockerfile frontend/Dockerfile 2>/dev/null; then
                            echo "미고정 태그($old)가 남아있습니다 — FR-003 위반" >&2
                            FAIL=1
                        fi
                    done

                    if [ "$FAIL" -eq 1 ]; then exit 1; fi
                    echo "이미지 태그 전부 패치 버전 고정 확인됨."
                '''
            }
        }

        stage('verify') {
            when { branch 'dev' }
            agent { label 'built-in' }
            steps {
                sh 'docker compose --profile core up -d --build'
                sh '''
                    # Jenkins 컨트롤러가 Docker-outside-of-Docker(호스트 소켓 마운트)로
                    # docker compose를 실행하므로, 뜨는 컨테이너는 Jenkins 컨테이너 자신이
                    # 아니라 호스트에 포트를 낸다. 그래서 Jenkins 컨테이너 안의 localhost가
                    # 아니라 Docker Desktop의 host.docker.internal로 접근해야 한다
                    # (2026-08-31 로컬 검증: localhost=000, host.docker.internal=200).
                    for i in $(seq 1 30); do
                        if curl -fsS http://host.docker.internal/health; then echo "core 기동검사 통과"; break; fi
                        if [ "$i" -eq 30 ]; then echo "core 기동검사 실패 — /health 미응답" >&2; exit 1; fi
                        sleep 3
                    done
                '''
            }
            post {
                always {
                    sh 'docker compose --profile core down'
                }
            }
        }

        // ── 배포 (CD) — EC2 도착 후 활성화 ──────────────────────────────────
        // 필요 Credentials(Jenkins Manage Jenkins → Credentials, ID는 아래와 정확히 일치해야 함):
        //   server-b-host (Secret text) · server-b-ssh-user (Secret text) ·
        //   server-b-ssh-key (SSH Username with private key)
        // 등록 전엔 withCredentials에서 자체적으로 실패한다 — 의도된 동작(adr/0001 체크리스트).
        stage('deploy') {
            when {
                branch 'main'
            }
            agent { label 'built-in' }
            steps {
                input message: '서버 B에 Blue-Green 배포할까요?', ok: '배포'
                withCredentials([
                    string(credentialsId: 'server-b-host', variable: 'SERVER_B_HOST'),
                    string(credentialsId: 'server-b-ssh-user', variable: 'SERVER_B_SSH_USER'),
                    sshUserPrivateKey(credentialsId: 'server-b-ssh-key', keyFileVariable: 'SERVER_B_SSH_KEY')
                ]) {
                    sh '''
                        ssh -i "$SERVER_B_SSH_KEY" -o StrictHostKeyChecking=accept-new \
                            "${SERVER_B_SSH_USER}@${SERVER_B_HOST}" \
                            "cd penguinmilk && git pull && ./deploy/switch-blue-green.sh"
                    '''
                }
            }
        }
    }
}
