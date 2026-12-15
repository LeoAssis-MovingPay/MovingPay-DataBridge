# Imagem para ECS/Fargate, no padrao ALB → container :3000 do vault.
ARG NODE_VERSION=22-bookworm-slim

FROM node:${NODE_VERSION} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:${NODE_VERSION} AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ENV AUTH_SECRET=build-placeholder
RUN npm run build

FROM node:${NODE_VERSION} AS runner
WORKDIR /app
ARG GIT_COMMIT=dev
ENV APP_VERSION=${GIT_COMMIT}
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV AUTH_TRUST_HOST=true

RUN mkdir -p .next dados && chown node:node .next dados
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/db ./db

USER node
EXPOSE 3000
CMD ["node", "server.js"]
