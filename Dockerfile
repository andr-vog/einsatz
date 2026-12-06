# Basis-Image per Digest gepinnt: Ein Tag lässt sich umhängen, der Digest
# nicht. Dependabot schlägt neue Versionen samt Digest vor; beide FROM-Zeilen
# nennen das Image ausgeschrieben, damit Dependabot sie findet.
FROM node:24.21.0-alpine@sha256:ebfe2f90462722a7a4de65e91990e97fe0d401c70e0e762c5b53302f905ec1c1 AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# .next/cache ist Build-Cache (~95 MB), den `next start` nicht braucht. Mit ins
# Image kopiert, ändert er sich bei jedem Build und wird bei jedem Deploy neu
# übertragen.
RUN npm run build && rm -rf .next/cache

FROM node:24.21.0-alpine@sha256:ebfe2f90462722a7a4de65e91990e97fe0d401c70e0e762c5b53302f905ec1c1 AS runner
WORKDIR /app
ENV NODE_ENV=production
# pg_dump/pg_restore für `npm run backup`, in der Version des Servers.
RUN apk add --no-cache postgresql18-client
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=builder --chown=node:node /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/next.config.ts ./next.config.ts
COPY --from=builder /app/src ./src
COPY --from=builder /app/tsconfig.json ./tsconfig.json
COPY docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x docker-entrypoint.sh \
  && mkdir -p /data/uploads /data/backups /data/patient-keys \
  && chown node:node /data/uploads /data/backups /data/patient-keys \
  && chmod 700 /data/patient-keys
EXPOSE 3000
ENV PORT=3000 HOSTNAME=0.0.0.0 UPLOADS_DIR=/data/uploads BACKUP_DIR=/data/backups \
  PATIENT_KEY_DIR=/data/patient-keys
# Gesund erst, wenn nach Migration und Seed der Server antwortet und die
# Datenbank erreicht (/gesund); darauf wartet
# `docker compose up --wait`.
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/gesund || exit 1
# Commit, aus dem das Image gebaut ist; der Update-Dienst gibt ihn mit
# (compose.prod.yaml). Erst hier, damit er den Cache davor nicht bricht.
ARG EINSATZ_VERSION=
ENV EINSATZ_VERSION=$EINSATZ_VERSION
USER node
# Ohne Argument Migration, Seed und Server in einem Container; `migrate` oder
# `serve` als Argument wählen einen der Schritte (siehe compose.prod.yaml).
ENTRYPOINT ["./docker-entrypoint.sh"]
