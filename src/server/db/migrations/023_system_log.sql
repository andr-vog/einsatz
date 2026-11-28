-- Systemprotokoll: technische Ereignisse ohne Einsatzbezug, nur anhängen.
-- Ändern, Löschen und Leeren sperren die Trigger ohne Ausnahme.
CREATE TABLE system_log (
  id          uuid PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  kind        text NOT NULL CHECK (kind IN (
                'fahrzeug-angelegt',
                'fahrzeug-geändert',
                'fahrzeug-deaktiviert',
                'fahrzeug-reaktiviert',
                'gliederung-angelegt',
                'gliederung-geändert',
                'gliederung-deaktiviert',
                'gliederung-reaktiviert')),
  actor       text,
  text        text NOT NULL
);

CREATE INDEX system_log_occurred_idx ON system_log (occurred_at);

CREATE FUNCTION system_log_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Das Systemprotokoll ist nicht änderbar.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER system_log_immutable
  BEFORE UPDATE OR DELETE ON system_log
  FOR EACH ROW EXECUTE FUNCTION system_log_immutable();

CREATE TRIGGER system_log_untruncatable
  BEFORE TRUNCATE ON system_log
  FOR EACH STATEMENT EXECUTE FUNCTION system_log_immutable();
