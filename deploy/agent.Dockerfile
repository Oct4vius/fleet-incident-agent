# The agent API. Runs the TypeScript sources directly (Node strips types), so there is no build step.
FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY agent/package.json agent/
COPY web/package.json web/
RUN npm ci --omit=dev --workspace @fleet/agent && npm cache clean --force

COPY agent/src agent/src
COPY agent/fixtures agent/fixtures
COPY data data
COPY evals/cases evals/cases
COPY evals/results evals/results

# Incidents started from the console live in a volume the unprivileged user can write.
RUN mkdir -p incidents && chown node:node incidents
USER node

ENV HOST=0.0.0.0 PORT=3000
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=3s --start-period=10s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "agent/src/cli/serve.ts"]
