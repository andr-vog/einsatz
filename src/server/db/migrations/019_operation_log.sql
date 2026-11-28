-- Technisches Einsatzprotokoll: nur anhängen. Ändern und Löschen sperrt der
-- Trigger; gelöscht wird ein Eintrag nur mit seinem Einsatz (Kaskade).
CREATE TABLE operation_log (
  id           uuid PRIMARY KEY,
  operation_id uuid NOT NULL REFERENCES operations (id) ON DELETE CASCADE,
  occurred_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  kind         text NOT NULL CHECK (kind IN (
                 'gerätelinks-eingeschaltet',
                 'gerätelinks-ausgeschaltet',
                 'traccar-zugeordnet',
                 'traccar-gelöst')),
  actor        text,
  text         text NOT NULL
);

CREATE INDEX operation_log_operation_idx ON operation_log (operation_id, occurred_at);

CREATE FUNCTION operation_log_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND NOT EXISTS (SELECT 1 FROM operations WHERE id = OLD.operation_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Das technische Einsatzprotokoll ist nicht änderbar.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER operation_log_immutable
  BEFORE UPDATE OR DELETE ON operation_log
  FOR EACH ROW EXECUTE FUNCTION operation_log_immutable();
