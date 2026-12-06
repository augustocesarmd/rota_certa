# O contexto de build é a raiz do repositório (ver docker-compose.yml): precisa de backend/ e frontend/.

# Etapa 1: compila a tela (React + Vite).
FROM node:22-alpine AS tela
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Etapa 2: instala tudo do back-end e compila o TypeScript.
FROM node:22-alpine AS build
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
COPY backend/tsconfig.json backend/tsconfig.build.json ./
COPY backend/src ./src
RUN npm run build

# Etapa de testes (docker compose --profile teste): a etapa de build mais os testes e a configuração.
FROM build AS testes
COPY backend/vitest.config.ts ./
COPY backend/migracoes ./migracoes
COPY backend/test ./test
CMD ["npx", "vitest", "run"]

# Etapa 3: imagem final só com o necessário para rodar.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PASTA_DA_TELA=/app/tela
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=tela /app/dist ./tela
COPY backend/migracoes ./migracoes
USER node
