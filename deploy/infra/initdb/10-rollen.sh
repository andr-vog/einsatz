#!/bin/sh
# Läuft einmal, wenn Postgres ein leeres Datenverzeichnis anlegt. Legt die
# beiden Rollen ohne Sonderrechte an; die Migration gibt ihnen bei jedem Start
# genau die Rechte, die sie brauchen. Eigentümer der Datenbank bleibt
# `einsatz` (POSTGRES_USER), den nur Migration und Sicherung kennen.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v app_pw="$APP_DB_PASSWORD" -v patient_pw="$PATIENT_DB_PASSWORD" <<'SQL'
CREATE ROLE einsatz_app LOGIN PASSWORD :'app_pw';
CREATE ROLE einsatz_patient LOGIN PASSWORD :'patient_pw';
SQL
