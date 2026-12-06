-- Schlüssel für externe Dienste, im Admin unter Einstellungen pflegbar statt
-- nur über Umgebungsvariablen. Jeder Wert liegt nur verschlüsselt hier
-- (AES-256-GCM mit AUTH_ENCRYPTION_KEY, der Name als Kontext), damit eine
-- gestohlene Sicherung oder ein Lesezugriff auf die Datenbank ihn nicht
-- preisgibt. Eine gesetzte Umgebungsvariable hat Vorrang. Infrastruktur-
-- Geheimnisse (Datenbank-URLs, AUTH_ENCRYPTION_KEY, PROXY_SECRET) gehören
-- nicht hierher; die Liste der Namen ist deshalb fest.
CREATE TABLE service_keys (
  name       text PRIMARY KEY CHECK (name IN (
    'W3W_API_KEY',
    'TRACCAR_URL',
    'TRACCAR_TOKEN',
    'TRACCAR_USER',
    'TRACCAR_PASSWORD')),
  sealed     text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL
);
