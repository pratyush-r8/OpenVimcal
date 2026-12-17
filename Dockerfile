# Self-host OpenVimcal on any machine with Docker. Data (offers, settings, your Google token) is kept
# in /data, so mount a volume there, and put it behind an HTTPS proxy (see README):
#   docker build -t openvimcal .
#   docker run -d -p 127.0.0.1:3000:3000 -v openvimcal-data:/data --env-file .env openvimcal
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 SLOTS_DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
USER node
VOLUME /data
EXPOSE 3000
CMD ["node", "server.js"]
