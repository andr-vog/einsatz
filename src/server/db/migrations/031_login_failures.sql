-- Kontosperre (Backlog 02): Fehlversuche bei der Passwort-Anmeldung je
-- Nutzername, gleich in welcher Schreibweise und ob es das Konto gibt. Nach
-- 10 Fehlversuchen in 15 Minuten ist die Passwort-Anmeldung 15 Minuten
-- gesperrt. In der Datenbank, damit ein Neustart keine Sperre aufhebt.
CREATE TABLE login_failures (
  username_lower text NOT NULL,
  failed_at      timestamptz NOT NULL
);

CREATE INDEX login_failures_username_idx
  ON login_failures (username_lower, failed_at);

CREATE TABLE login_locks (
  username_lower text PRIMARY KEY,
  locked_until   timestamptz NOT NULL
);

ALTER TABLE system_log DROP CONSTRAINT system_log_kind_check;
ALTER TABLE system_log ADD CONSTRAINT system_log_kind_check
  CHECK (kind IN (
    'fahrzeug-angelegt',
    'fahrzeug-geändert',
    'fahrzeug-deaktiviert',
    'fahrzeug-reaktiviert',
    'gliederung-angelegt',
    'gliederung-geändert',
    'gliederung-deaktiviert',
    'gliederung-reaktiviert',
    'anmeldung-erfolgreich',
    'anmeldung-fehlgeschlagen',
    'anmeldung-gesperrt',
    'nutzer-angelegt',
    'nutzer-rolle-geändert',
    'nutzer-passwort-zurückgesetzt',
    'nutzer-passwort-geändert',
    'nutzer-deaktiviert',
    'nutzer-reaktiviert',
    'nutzer-entsperrt'));
