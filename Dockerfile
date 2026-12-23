FROM node:22-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY backend/package.json backend/package-lock.json ./backend/
RUN npm ci --omit=dev --prefix backend

COPY backend ./backend
COPY solver ./solver

ENV NODE_ENV=production
EXPOSE 4000
CMD ["node", "backend/src/server.js"]
