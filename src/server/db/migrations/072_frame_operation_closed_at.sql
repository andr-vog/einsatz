-- Wann ein Rahmeneinsatz endete, setzt die Datenbank selbst, und danach
-- bleibt es (Security-Check 3, Fund 3). Daran hängen die Frist für das
-- Löschen der Patientenprotokolle (`patient.purge_expired()`, 10 Jahre) und
-- was die Mobilansicht noch zeigt; die Laufzeit-Rolle soll sie weder beim
-- Abschließen noch danach verschieben können.
CREATE FUNCTION frame_operation_closed_at_fixed() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'closed' THEN
    IF NEW.closed_at IS DISTINCT FROM OLD.closed_at THEN
      RAISE EXCEPTION 'Wann der Rahmeneinsatz endete, lässt sich nicht ändern.';
    END IF;
  ELSIF NEW.status = 'closed' THEN
    NEW.closed_at := clock_timestamp();
  ELSE
    NEW.closed_at := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER frame_operations_closed_at_fixed
  BEFORE UPDATE ON frame_operations
  FOR EACH ROW EXECUTE FUNCTION frame_operation_closed_at_fixed();

CREATE FUNCTION frame_operation_closed_at_on_insert() RETURNS trigger AS $$
BEGIN
  NEW.closed_at := CASE WHEN NEW.status = 'closed' THEN clock_timestamp() END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER frame_operations_closed_at_on_insert
  BEFORE INSERT ON frame_operations
  FOR EACH ROW EXECUTE FUNCTION frame_operation_closed_at_on_insert();
