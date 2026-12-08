# Stage 1: Build the React frontend with Vite
FROM node:22-slim AS frontend-builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY index.html vite.config.js ./
COPY public ./public
COPY src ./src

RUN npm run build

# Stage 2: Production runtime serving Express API + built frontend
FROM node:22-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080
ENV STATIC_DIR=/app/dist

COPY server/package*.json ./server/
RUN npm ci --omit=dev --prefix server && npm cache clean --force

COPY server/src ./server/src
COPY --from=frontend-builder /app/dist ./dist

RUN chown -R node:node /app
USER node

EXPOSE 8080

CMD ["node", "server/src/index.js"]
