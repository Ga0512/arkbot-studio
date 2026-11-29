FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 ARKBOT_DATA_DIR=/data
WORKDIR /app
RUN mkdir -p /data && chown node:node /data
COPY package.json server.mjs ./
COPY src/ ./src/
COPY worker/scene-schema.mjs worker/scene-constraints.mjs ./worker/
COPY public/ ./public/
USER node
EXPOSE 3000
VOLUME ["/data"]
CMD ["node","server.mjs"]
