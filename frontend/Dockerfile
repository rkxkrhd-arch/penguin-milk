# Next.js 15 — standalone 출력으로 런타임 이미지를 얇게 유지한다(next.config.ts).
# 패키지 매니저는 pnpm — 버전은 package.json의 packageManager와 아래 설치 버전을 같이 맞춘다.
# corepack은 쓰지 않는다: 이미지에 번들된 corepack이 pnpm 배포 서명 검증에서 실패한다
# (verifySignature → fetchLatestStableVersion). npm으로 직접 고정 설치하는 편이 재현성이 높다.
# pnpm은 node_modules를 심볼릭 링크로 만들기 때문에 스테이지 간 복사가 깨진다 —
# 설치와 빌드를 한 스테이지에서 끝내고, 런타임에는 standalone 산출물만 넘긴다.
# Node는 22 LTS — pnpm 11이 node>=22.13을 요구한다(20.17에서는 pnpm이 기동조차 못 한다).
# 이미지 태그는 패치까지 고정(008 FR-003).
FROM node:22.20.0-alpine AS build
WORKDIR /app
RUN npm install -g pnpm@11.10.0 --no-audit --no-fund
# pnpm-workspace.yaml에 allowBuilds가 들어 있다. 빼먹으면 pnpm 11이
# "승인 안 된 빌드 스크립트가 있다"며 install 자체를 exit 1로 끝낸다.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
# 계약(openapi.yaml)은 빌드 컨텍스트 밖이라 schema.d.ts는 커밋된 생성물을 그대로 쓴다.
# standalone은 이 빌드에서만 켠다 — 로컬 `pnpm start`는 일반 모드로 남는다.
ENV BUILD_STANDALONE=1
RUN pnpm build

FROM node:22.20.0-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
# ⚠️ standalone은 public/을 자동으로 넣어 주지 않는다 — 직접 복사해야 한다.
# 빠지면 정적 자산이 404인데 **빌드도 헬스체크도 통과한다**. 지구본이 육지 없이
# 파란 구로만 보이고 콘솔에만 404가 찍힌다(2026-09-02 실제로 걸림).
COPY --from=build /app/public ./public
EXPOSE 3000
CMD ["node", "server.js"]
