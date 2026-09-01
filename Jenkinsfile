// 펭귄밀크 CI/CD — Jenkins Declarative Pipeline (S15P21E103-16, GitLab CI 폐기 후 전환)
//
// 스테이지 골격만 선언한 상태(T004). 각 스테이지의 실제 스크립트는:
//   build/test/lint  -> T005~T007
//   verify           -> T014 (core:boot-check 이식, contracts/health-check.md)
//   deploy           -> T027 (SERVER_B_HOST 등 Credentials 등록 전까지는 실패가 의도된 동작)
//
// 참고: research.md R1(파이프라인 구조) · runbook/ci-cd-status.md(폐기된 .gitlab-ci.yml 이력)

pipeline {
    agent any

    stages {
        stage('build') {
            steps {
                echo 'TODO(T005): backend:build(gradle bootJar), frontend:build(corepack enable && pnpm install --frozen-lockfile && pnpm build)'
            }
        }

        stage('test') {
            steps {
                echo 'TODO(T007): gradle test — 001부터 NF-01 실질화 전까지 결과 기록만'
            }
        }

        stage('lint') {
            steps {
                echo 'TODO(T006): image-tag lint 이식 — latest/미고정 패치 버전 검사(FR-003)'
            }
        }

        stage('verify') {
            when { branch 'dev' }
            steps {
                echo 'TODO(T014): core:boot-check 이식 — docker compose --profile core up + /health 폴링'
            }
        }

        stage('deploy') {
            when {
                branch 'main'
            }
            steps {
                script {
                    input message: '서버 B에 Blue-Green 배포할까요?', ok: '배포'
                }
                echo 'TODO(T027): SSH로 서버 B 접속 -> deploy/switch-blue-green.sh 실행 (Credentials 미등록 시 의도된 실패)'
            }
        }
    }
}
