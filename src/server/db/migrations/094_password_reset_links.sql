-- Passwort selbst zurücksetzen (Spezifikation 26).
--
-- Rücksetzlink: Einmallink per E-Mail, 60 Minuten gültig, mit dem eine Person
-- ihr Passwort neu setzt. Nur der SHA-256 des Tokens ist gespeichert. Ein
-- neuer Link beendet offene ältere; die Zeilen bleiben bis zum Aufräumen
-- stehen, damit sich die Mails je Konto und Stunde zählen lassen.
CREATE TABLE password_reset_links (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  mailed_to  text NOT NULL
);
CREATE INDEX password_reset_links_user_idx
  ON password_reset_links (user_id, created_at);

-- Neue Einträge im Systemprotokoll.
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
    'nutzer-gelöscht',
    'nutzer-entsperrt',
    'nutzer-passkey-hinzugefügt',
    'nutzer-passkey-entfernt',
    'nutzer-einrichtungslink-erzeugt',
    'nutzer-einrichtungslink-widerrufen',
    '2fa-eingerichtet',
    '2fa-abgeschaltet',
    '2fa-zurückgesetzt',
    'wiederherstellungscodes-erzeugt',
    'wiederherstellungscode-genutzt',
    'einstellung-geändert',
    'patientenauskunft',
    'aktualisierung-angefordert',
    'übung-gekennzeichnet',
    'übung-gelöscht',
    'dashboard-angelegt',
    'dashboard-geändert',
    'dashboard-gelöscht',
    'helfer-angelegt',
    'helfer-geändert',
    'helfer-eingeladen',
    'helfer-einladung-eingelöst',
    'passwort-link-verschickt',
    'nutzer-email-geändert'));
