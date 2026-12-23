# The console: built with Vite, served by nginx, which also forwards /api to the agent.
FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY agent/package.json agent/
COPY web/package.json web/
RUN npm ci --workspace @fleet/web
COPY web web
RUN npm run build --workspace @fleet/web

FROM nginx:stable-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/web/dist /usr/share/nginx/html
