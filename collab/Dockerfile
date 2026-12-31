# The real-time sync server. Build from the repository root:
#   docker build -f collab/Dockerfile -t qms-sync .
FROM node:24-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json prisma.config.ts tsconfig.json ./
COPY prisma ./prisma
COPY patches ./patches
RUN npm ci
COPY src ./src
COPY collab ./collab
ENV NODE_ENV=production PORT=1234
EXPOSE 1234
USER node
CMD ["npx", "tsx", "collab/server.ts"]
