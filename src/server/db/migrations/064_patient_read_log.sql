-- Lesezugriffs-Protokoll (Spezifikation 20, Voraussetzung 4): Jeder
-- Lesezugriff auf ein Patientenprotokoll, auch das Mitlesen der Führung, mit
-- wer, welchem Gerät, wann und welchem Protokoll, ohne Inhalte. Nur
-- anhängen wie das Systemprotokoll; es bleibt so lange wie die Protokolle.
CREATE TABLE patient.read_log (
  id             uuid PRIMARY KEY,
  read_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  record_id      uuid NOT NULL REFERENCES patient.records (id),
  -- Wer, als Momentaufnahme: Nutzername bzw. Stelle und Gerät.
  reader         text NOT NULL CHECK (btrim(reader) <> ''),
  -- Das Konto, wenn ein Nutzer las; ohne Fremdschlüssel, weil Konten
  -- gelöscht werden können, der Eintrag aber bleibt.
  reader_user_id uuid,
  device         text NOT NULL CHECK (btrim(device) <> '')
);

CREATE INDEX read_log_record_idx ON patient.read_log (record_id, read_at);

CREATE FUNCTION patient.read_log_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Das Lesezugriffs-Protokoll ist nicht änderbar.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER read_log_immutable
  BEFORE UPDATE OR DELETE ON patient.read_log
  FOR EACH ROW EXECUTE FUNCTION patient.read_log_immutable();

CREATE TRIGGER read_log_untruncatable
  BEFORE TRUNCATE ON patient.read_log
  FOR EACH STATEMENT EXECUTE FUNCTION patient.read_log_immutable();
