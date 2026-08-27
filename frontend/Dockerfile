# 골격 단계 스텁 — 001 이후 실제 화면 코드로 교체된다.
FROM node:20.17.0-alpine AS build
WORKDIR /app
COPY package.json ./
RUN npm install
COPY . .
RUN npm run build

FROM nginx:1.27.5-alpine
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
