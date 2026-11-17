FROM node:22-slim

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY server/package*.json ./server/
COPY server/prisma ./server/prisma
RUN npm ci --prefix server

COPY . .

RUN npm run build

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

CMD ["npm", "run", "start", "--prefix", "server"]
