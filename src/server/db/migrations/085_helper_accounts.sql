-- Persönliche Zugänge für Helfer (Spezifikation 24, Etappe 1).
--
-- Neue Rolle „Helfer“. Helfer heißen nach festem Schema Gliederungskürzel +
-- Vorname + Nachname („STMVicoVogelgesang“) und lassen sich vorab anlegen,
-- bevor sie einen Zugang haben (access_since NULL): Sie können dann schon
-- eingeteilt werden (Etappe 2), sich aber nicht anmelden. Einen Zugang
-- bekommen sie über eine Einladung (Einmallink, 7 Tage) oder über den
-- Registrierungs-QR eines Rahmeneinsatzes.

ALTER TABLE organizational_units
  ADD COLUMN abbreviation text CHECK (abbreviation ~ '^[A-Z]{2,4}$');
CREATE UNIQUE INDEX organizational_units_abbreviation_idx
  ON organizational_units (abbreviation);

ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'fuehrung', 'mitarbeit', 'einsatzleiter_mobil', 'helfer'));

-- Bestehende Konten haben einen Zugang; nur vorab angelegte Helfer nicht.
ALTER TABLE users
  ADD COLUMN first_name text CHECK (length(btrim(first_name)) BETWEEN 1 AND 100),
  ADD COLUMN last_name text CHECK (length(btrim(last_name)) BETWEEN 1 AND 100),
  ADD COLUMN organizational_unit_id uuid REFERENCES organizational_units (id),
  ADD COLUMN email text CHECK (length(email) <= 254 AND email LIKE '%_@_%'),
  ADD COLUMN access_since timestamptz DEFAULT now();
UPDATE users SET access_since = created_at;
ALTER TABLE users ADD CONSTRAINT users_helper_name_check
  CHECK (role <> 'helfer'
         OR (first_name IS NOT NULL AND last_name IS NOT NULL
             AND organizational_unit_id IS NOT NULL));

-- Einladung: Einmallink, mit dem ein Helfer sein Passwort setzt. Nur der
-- SHA-256 des Tokens ist gespeichert.
CREATE TABLE invitations (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  mailed_to  text
);
CREATE INDEX invitations_user_idx ON invitations (user_id);

-- Registrierungs-QR je Rahmeneinsatz. Der Code ist als SHA-256 zum Nachschlagen
-- und mit AUTH_ENCRYPTION_KEY verschlüsselt gespeichert, damit die Führung
-- ihn den ganzen Dienst über wieder zeigen kann. Höchstens ein gültiger je
-- Rahmeneinsatz; ein neuer widerruft den alten.
CREATE TABLE registration_codes (
  id                 uuid PRIMARY KEY,
  frame_operation_id uuid NOT NULL REFERENCES frame_operations (id) ON DELETE CASCADE,
  code_hash          text NOT NULL UNIQUE,
  code_secret        text NOT NULL,
  created_by         text NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  revoked_at         timestamptz,
  revoked_by         text,
  CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE UNIQUE INDEX registration_codes_open_idx
  ON registration_codes (frame_operation_id) WHERE revoked_at IS NULL;

-- Wer sich über den Registrierungs-QR eines Rahmeneinsatzes registriert hat.
-- „neu“: ein neues Konto, sofort mit Zugang. „zuordnung“: der Name gehört
-- einem vorab angelegten Helfer ohne Zugang; das gewählte Passwort wartet
-- hier, bis die Führung bestätigt, dass es diese Person ist.
CREATE TABLE registrations (
  id                    uuid PRIMARY KEY,
  frame_operation_id    uuid NOT NULL REFERENCES frame_operations (id) ON DELETE CASCADE,
  user_id               uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind                  text NOT NULL CHECK (kind IN ('neu', 'zuordnung')),
  created_at            timestamptz NOT NULL DEFAULT now(),
  pending_password_hash text,
  resolved_at           timestamptz,
  resolved_by           text,
  outcome               text CHECK (outcome IN ('bestätigt', 'abgelehnt')),
  CHECK ((resolved_at IS NULL) = (resolved_by IS NULL)),
  CHECK ((resolved_at IS NULL) = (outcome IS NULL)),
  CHECK (kind = 'zuordnung' OR (pending_password_hash IS NULL AND resolved_at IS NULL)),
  CHECK (kind = 'neu' OR resolved_at IS NOT NULL OR pending_password_hash IS NOT NULL)
);
CREATE INDEX registrations_frame_operation_idx ON registrations (frame_operation_id);
CREATE UNIQUE INDEX registrations_open_claim_idx
  ON registrations (user_id) WHERE kind = 'zuordnung' AND resolved_at IS NULL;

-- Wer in einem Rahmeneinsatz als anwesend gemeldet ist (registriert oder
-- „Ich bin da“), noch ohne Einteilung.
CREATE TABLE attendances (
  frame_operation_id uuid NOT NULL REFERENCES frame_operations (id) ON DELETE CASCADE,
  user_id            uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  since              timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (frame_operation_id, user_id)
);

ALTER TABLE frame_operation_log DROP CONSTRAINT frame_operation_log_kind_check;
ALTER TABLE frame_operation_log ADD CONSTRAINT frame_operation_log_kind_check
  CHECK (kind IN (
    'gerätelinks-eingeschaltet',
    'gerätelinks-ausgeschaltet',
    'traccar-zugeordnet',
    'traccar-gelöst',
    'traccar-veraltet',
    'traccar-live',
    'mitarbeit-zugewiesen',
    'mitarbeit-entzogen',
    'fahrzeug-eingesetzt',
    'fahrzeug-herausgelöst',
    'fahrzeugstatus',
    'sprechwunsch',
    'sprechwunsch-quittiert',
    'besatzung-geändert',
    'fahrzeug-verknüpft',
    'fahrzeug-verknüpfung-gelöst',
    'einsatz-eröffnet',
    'einsatz-geändert',
    'einsatz-abgeschlossen',
    'einsatz-wieder-geöffnet',
    'fahrzeug-zugewiesen',
    'fahrzeug-zurück-im-pool',
    'abschnitt-angelegt',
    'abschnitt-umbenannt',
    'dienst-vorbereitet',
    'dienst-eröffnet',
    'dienst-nicht-durchgeführt',
    'stelle-angelegt',
    'stelle-umbenannt',
    'geplanter-beginn-geändert',
    'zum-rahmeneinsatz-erweitert',
    'archiv-erzeugt',
    'archiv-fehlgeschlagen',
    'fahrzeug-angenommen',
    'fahrzeug-abgegangen',
    'stelle-verknüpft',
    'stelle-verknüpfung-gelöst',
    'raumcode-erzeugt',
    'raumgerät-angemeldet',
    'raumgeräte-abgemeldet',
    'ansichtslink-erzeugt',
    'ansichtslink-widerrufen',
    'uhs-code-erzeugt',
    'helfercode-erzeugt',
    'patientengerät-angemeldet',
    'patientengerät-abgemeldet',
    'patientenprotokoll-angelegt',
    'patientenprotokoll-übergeben',
    'patientenprotokoll-abgeschlossen',
    'patientenprotokolle-abgelegt',
    'patientenablage-fehlgeschlagen',
    'patientenprotokolle-gelöscht',
    'patientenprotokoll-konfiguriert',
    'als-übung-gekennzeichnet',
    'archiv-versendet',
    'archiv-versand-fehlgeschlagen',
    'uhs-bereich-angelegt',
    'uhs-bereich-geändert',
    'uhs-bereich-stillgelegt',
    'notiz-geändert',
    'registrierungscode-erzeugt',
    'registrierungscode-widerrufen',
    'helfer-registriert',
    'helfer-anwesend',
    'registrierung-bestätigt',
    'registrierung-abgelehnt'));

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
    'helfer-einladung-eingelöst'));
