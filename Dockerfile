FROM node:26-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends build-essential python3 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN npm install -g pnpm@9.15.9
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod --ignore-scripts && pnpm rebuild better-sqlite3

FROM node:26-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
ARG DEVOS_COMMIT
ENV DEVOS_COMMIT=$DEVOS_COMMIT
COPY --from=build /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY migrations ./migrations
COPY skills ./skills
COPY tooling/entrypoint.sh ./tooling/entrypoint.sh
EXPOSE 8080
ENTRYPOINT ["/app/tooling/entrypoint.sh"]
