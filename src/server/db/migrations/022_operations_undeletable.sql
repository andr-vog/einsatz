-- Einsätze sind Dokumentation und werden nie gelöscht; ein versehentlich
-- angelegter wird leer abgeschlossen. Der Trigger sperrt DELETE und TRUNCATE
-- auch an der Anwendung vorbei.
CREATE FUNCTION operations_undeletable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Einsätze lassen sich nicht löschen; einen versehentlich angelegten Einsatz leer abschließen.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER operations_undeletable
  BEFORE DELETE ON operations
  FOR EACH ROW EXECUTE FUNCTION operations_undeletable();

CREATE TRIGGER operations_untruncatable
  BEFORE TRUNCATE ON operations
  FOR EACH STATEMENT EXECUTE FUNCTION operations_undeletable();

-- Das technische Einsatzprotokoll hängt nicht mehr per Kaskade am Einsatz,
-- und seine Einträge lassen sich ohne Ausnahme weder ändern noch löschen.
ALTER TABLE operation_log
  DROP CONSTRAINT operation_log_operation_id_fkey,
  ADD CONSTRAINT operation_log_operation_id_fkey
    FOREIGN KEY (operation_id) REFERENCES operations (id) ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION operation_log_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Das technische Einsatzprotokoll ist nicht änderbar.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER operation_log_untruncatable
  BEFORE TRUNCATE ON operation_log
  FOR EACH STATEMENT EXECUTE FUNCTION operation_log_immutable();
