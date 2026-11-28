-- Nutzer stehen als Urheber im ETB und in den Protokollen und werden deshalb
-- nie gelöscht, sondern deaktiviert. Die Trigger sperren DELETE und TRUNCATE
-- auch an der Anwendung vorbei.
ALTER TABLE users ADD COLUMN deactivated_at timestamptz;

CREATE FUNCTION users_undeletable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Nutzer lassen sich nicht löschen, nur deaktivieren.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_undeletable
  BEFORE DELETE ON users
  FOR EACH ROW EXECUTE FUNCTION users_undeletable();

CREATE TRIGGER users_untruncatable
  BEFORE TRUNCATE ON users
  FOR EACH STATEMENT EXECUTE FUNCTION users_undeletable();

-- Anmeldungen und Änderungen an Nutzerkonten im Systemprotokoll, bei
-- Anmeldungen mit der gekürzten IP-Adresse (IPv4 /24, IPv6 /48).
ALTER TABLE system_log ADD COLUMN ip text;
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
    'nutzer-angelegt',
    'nutzer-rolle-geändert',
    'nutzer-passwort-zurückgesetzt',
    'nutzer-passwort-geändert',
    'nutzer-deaktiviert',
    'nutzer-reaktiviert'));
