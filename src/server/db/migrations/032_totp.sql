-- Zwei-Faktor-Anmeldung mit TOTP (Backlog 02). Das Geheimnis liegt nur
-- verschlüsselt in der Datenbank (AES-256-GCM, Schlüssel AUTH_ENCRYPTION_KEY);
-- totp_pending_secret hält es während der Einrichtung, bis ein Code es
-- bestätigt. totp_last_step verhindert, dass ein Code zweimal gilt.
ALTER TABLE users
  ADD COLUMN totp_secret         text,
  ADD COLUMN totp_pending_secret text,
  ADD COLUMN totp_enabled_at     timestamptz,
  ADD COLUMN totp_last_step      bigint;

-- Wiederherstellungscodes: nur ihr Hash, jeder einmal nutzbar.
CREATE TABLE recovery_codes (
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  code_hash  text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at    timestamptz,
  PRIMARY KEY (user_id, code_hash)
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
    'nutzer-entsperrt',
    '2fa-eingerichtet',
    '2fa-abgeschaltet',
    '2fa-zurückgesetzt',
    'wiederherstellungscodes-erzeugt',
    'wiederherstellungscode-genutzt',
    'einstellung-geändert'));
