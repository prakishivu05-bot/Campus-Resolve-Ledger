FROM docker.io/library/node:22-alpine

WORKDIR /app

# Install production dependencies first for better layer caching
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy application source, migrations, and guarded scripts
COPY src ./src
COPY migrations ./migrations
COPY scripts ./scripts
COPY .env.example ./.env.example

# Create persistent upload directory structure owned by non-root node user (UID/GID 1000)
RUN mkdir -p /var/lib/crl/uploads/complaints /var/lib/crl/uploads/resolutions \
  && chown -R node:node /app /var/lib/crl/uploads

USER node

ENV NODE_ENV=production
ENV PORT=5000
ENV UPLOAD_STORAGE_DIR=/var/lib/crl/uploads

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/server.js"]
