# Next.js 15 — standalone 출력으로 런타임 이미지를 얇게 유지한다(next.config.ts `output: "standalone"`).
# 이미지 태그는 패치까지 고정(008 FR-003).
FROM node:20.17.0-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:20.17.0-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# 계약(openapi.yaml)은 빌드 컨텍스트 밖이라 schema.d.ts는 커밋된 생성물을 그대로 쓴다.
# standalone은 이 빌드에서만 켠다(next.config.ts) — 로컬 `npm run start`는 일반 모드로 남는다.
ENV BUILD_STANDALONE=1
RUN npm run build

FROM node:20.17.0-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
EXPOSE 3000
CMD ["node", "server.js"]
