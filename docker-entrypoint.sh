#!/bin/sh
set -e

# Ohne Argument alles in einem Container, wie bisher: Schema aktualisieren,
# Erst-Admin sicherstellen, Server starten. compose.prod.yaml trennt die
# Schritte, damit der Server die URL des Eigentümers der Datenbank
# (MIGRATION_DATABASE_URL) und das Passwort des Erst-Admins nie sieht:
#   migrate   Schema aktualisieren und Erst-Admin sicherstellen, dann Ende
#   serve     nur den Server starten
case "${1:-}" in
  "")
    npm run db:migrate
    npm run db:seed
    exec node_modules/.bin/next start
    ;;
  migrate)
    npm run db:migrate
    npm run db:seed
    ;;
  serve)
    exec node_modules/.bin/next start
    ;;
  *)
    echo "Aufruf: docker-entrypoint.sh [migrate|serve]" >&2
    exit 2
    ;;
esac
