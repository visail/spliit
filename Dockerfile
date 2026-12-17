FROM node:24-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tailwind.config.js prisma.config.ts ./
COPY prisma prisma
COPY messages messages
COPY src src
COPY public public
COPY room room
RUN node room/build.mjs
USER node
CMD ["sh","-ec","node_modules/.bin/prisma migrate deploy && exec node --import tsx room/server.mjs"]
