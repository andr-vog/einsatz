-- Passkeys (WebAuthn, Backlog 02 Schritt 3). Gespeichert wird nur der
-- öffentliche Schlüssel; der Zähler hilft, kopierte Authenticatoren zu
-- erkennen. Ein Nutzer kann mehrere Passkeys haben und jeden einzeln löschen.
CREATE TABLE passkeys (
  id            uuid PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  credential_id text NOT NULL UNIQUE,
  public_key    bytea NOT NULL,
  counter       bigint NOT NULL DEFAULT 0,
  transports    text[] NOT NULL DEFAULT '{}',
  name          text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz
);
CREATE INDEX passkeys_user_id ON passkeys (user_id);

-- Offene WebAuthn-Abfragen: jede gilt einmal und nur kurz. Eine Abfrage zur
-- Registrierung gehört einem Nutzer, eine zur Anmeldung noch niemandem.
CREATE TABLE webauthn_challenges (
  challenge  text PRIMARY KEY,
  purpose    text NOT NULL CHECK (purpose IN ('registrierung', 'anmeldung')),
  user_id    uuid REFERENCES users (id) ON DELETE RESTRICT,
  expires_at timestamptz NOT NULL,
  CHECK ((purpose = 'registrierung') = (user_id IS NOT NULL))
);
CREATE INDEX webauthn_challenges_expires_at ON webauthn_challenges (expires_at);

ALTER TABLE system_log DROP CONSTRAINT system_log_kind_check;
ALTER TABLE system_log ADD CONSTRAINT system_log_kind_check
  CHECK (kind IN (
    'fahrzeug-angelegt',
    'fahrzeug-geändert',
    'fahrzeug-deaktiviert',
    'fahrzeug-reaktiviert',
    'fahrzeugart-angelegt',
    'fahrzeugart-geändert',
    'fahrzeugart-deaktiviert',
    'fahrzeugart-reaktiviert',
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
    'nutzer-passkey-hinzugefügt',
    'nutzer-passkey-entfernt',
    '2fa-eingerichtet',
    '2fa-abgeschaltet',
    '2fa-zurückgesetzt',
    'wiederherstellungscodes-erzeugt',
    'wiederherstellungscode-genutzt',
    'einstellung-geändert'));
