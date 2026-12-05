-- Rahmeneinsatz-Nummer (Migration 070): Es zählt das Jahr des Dienstes
-- (Andreas, 05.12.2026), nicht das der Anlage. Bei einer Vorbereitung ist das
-- das Jahr des geplanten Beginns, sonst das der Anlage, jeweils deutsche Zeit.
-- Verschiebt sich der geplante Beginn einer Vorbereitung in ein anderes Jahr,
-- bekommt sie dort eine neue Nummer; sonst ändert sie sich nie, auch nicht
-- mit „Dienst eröffnen“.

CREATE FUNCTION frame_operation_year(at timestamptz) RETURNS integer AS $$
  SELECT extract(year FROM at AT TIME ZONE 'Europe/Berlin')::integer;
$$ LANGUAGE sql STABLE;

CREATE FUNCTION frame_operations_next_number(y integer) RETURNS integer AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('frame-operation-number:' || y));
  RETURN (SELECT COALESCE(MAX(number), 0) + 1 FROM frame_operations WHERE year = y);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION frame_operations_assign_number() RETURNS trigger AS $$
BEGIN
  NEW.year := frame_operation_year(
    CASE WHEN NEW.status = 'planned' THEN COALESCE(NEW.planned_start, now())
         ELSE now() END);
  NEW.number := frame_operations_next_number(NEW.year);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION frame_operations_number_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.year IS DISTINCT FROM OLD.year OR NEW.number IS DISTINCT FROM OLD.number THEN
    RAISE EXCEPTION 'Die Nummer eines Rahmeneinsatzes lässt sich nicht ändern.';
  END IF;
  IF OLD.status = 'planned' AND NEW.status = 'planned'
     AND NEW.planned_start IS NOT NULL
     AND frame_operation_year(NEW.planned_start) <> OLD.year THEN
    NEW.year := frame_operation_year(NEW.planned_start);
    NEW.number := frame_operations_next_number(NEW.year);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER frame_operations_number_fixed ON frame_operations;
CREATE TRIGGER frame_operations_number_fixed
  BEFORE UPDATE OF year, number, planned_start ON frame_operations
  FOR EACH ROW EXECUTE FUNCTION frame_operations_number_fixed();

-- Bestand: Vorbereitungen, deren geplanter Beginn in einem anderen Jahr liegt
-- als ihre Nummer, bekommen eine Nummer im Jahr des Dienstes.
ALTER TABLE frame_operations DISABLE TRIGGER frame_operations_number_fixed;
DO $$
DECLARE
  op record;
  y integer;
BEGIN
  FOR op IN
    SELECT id, planned_start FROM frame_operations
     WHERE status = 'planned' AND planned_start IS NOT NULL
       AND frame_operation_year(planned_start) <> year
     ORDER BY started_at, id
  LOOP
    y := frame_operation_year(op.planned_start);
    UPDATE frame_operations
       SET year = y, number = frame_operations_next_number(y)
     WHERE id = op.id;
  END LOOP;
END;
$$;
ALTER TABLE frame_operations ENABLE TRIGGER frame_operations_number_fixed;
