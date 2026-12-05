-- Security-Audit 2 N13: Ein Admin kann ein deaktiviertes Konto löschen
-- (Art. 17 DSGVO). Anmeldedaten, Passkeys, TOTP, Sitzungen und offene
-- Abfragen verschwinden mit dem Konto. Der Nutzername steht als Text weiter
-- als Urheber im ETB und in den Protokollen; damit er dort eindeutig bleibt,
-- ist er danach für neue Konten gesperrt.
CREATE TABLE deleted_usernames (
  username   text NOT NULL,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  deleted_by text
);
CREATE UNIQUE INDEX deleted_usernames_lower_idx
  ON deleted_usernames (lower(username));

-- Gesperrte Namen bleiben gesperrt, auch an der App vorbei.
CREATE FUNCTION deleted_usernames_fixed() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Gelöschte Nutzernamen bleiben gesperrt.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER deleted_usernames_fixed
  BEFORE DELETE OR UPDATE ON deleted_usernames
  FOR EACH ROW EXECUTE FUNCTION deleted_usernames_fixed();
CREATE TRIGGER deleted_usernames_no_truncate
  BEFORE TRUNCATE ON deleted_usernames
  FOR EACH STATEMENT EXECUTE FUNCTION deleted_usernames_fixed();

-- Kein Konto übernimmt den Namen eines gelöschten.
CREATE FUNCTION username_not_deleted() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM deleted_usernames
              WHERE lower(username) = lower(NEW.username)) THEN
    RAISE EXCEPTION 'Der Nutzername „%“ gehörte einem gelöschten Konto.', NEW.username
      USING ERRCODE = 'unique_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_username_not_deleted
  BEFORE INSERT OR UPDATE OF username ON users
  FOR EACH ROW EXECUTE FUNCTION username_not_deleted();

-- Gelöscht wird nur ein deaktiviertes Konto, dessen Name schon gesperrt ist:
-- also nur auf dem Weg der App, in einer Transaktion.
CREATE OR REPLACE FUNCTION users_undeletable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.deactivated_at IS NOT NULL
       AND EXISTS (SELECT 1 FROM deleted_usernames
                    WHERE lower(username) = lower(OLD.username)) THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'Nutzer lassen sich nur deaktiviert und über die Verwaltung löschen.';
END;
$$ LANGUAGE plpgsql;

-- Enthält auch den Eintrag aus 059 (Einrichtungslink widerrufen), damit die
-- Reihenfolge der Migrationen keinen Eintrag verliert.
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
    'einstellung-geändert'));
