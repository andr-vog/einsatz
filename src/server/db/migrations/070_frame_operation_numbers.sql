-- Jeder Rahmeneinsatz bekommt eine eindeutige Nummer aus Jahr und laufender
-- Nummer im Jahr, angezeigt als „2026-014“ (Andreas, 05.12.2026). Damit sind
-- „P 12“ und „E 3“ zusammen mit ihr eindeutig: „2026-014 / P 12“. Das Jahr
-- ist das des Dienstes (Andreas, 05.12.2026): bei einer Vorbereitung das des
-- geplanten Beginns, sonst das der Anlage, jeweils deutsche Zeit. Die Nummer
-- vergibt die Datenbank; verschiebt sich der geplante Beginn einer
-- Vorbereitung in ein anderes Jahr, bekommt sie dort eine neue. Sonst ändert
-- sie sich nie, auch nicht mit „Dienst eröffnen“.
ALTER TABLE frame_operations
  ADD COLUMN year integer,
  ADD COLUMN number integer;

CREATE FUNCTION frame_operation_year(at timestamptz) RETURNS integer AS $$
  SELECT extract(year FROM at AT TIME ZONE 'Europe/Berlin')::integer;
$$ LANGUAGE sql STABLE;

-- Bestand: je Jahr in der Reihenfolge des Beginns.
WITH numbered AS (
  SELECT id, y,
         row_number() OVER (PARTITION BY y ORDER BY started_at, id) AS n
    FROM (SELECT id, started_at,
                 frame_operation_year(CASE WHEN status = 'planned'
                                           THEN COALESCE(planned_start, started_at)
                                           ELSE started_at END) AS y
            FROM frame_operations) o
)
UPDATE frame_operations o SET year = numbered.y, number = numbered.n
  FROM numbered WHERE numbered.id = o.id;

ALTER TABLE frame_operations
  ALTER COLUMN year SET NOT NULL,
  ALTER COLUMN number SET NOT NULL,
  ADD CONSTRAINT frame_operations_number_check CHECK (number > 0),
  ADD CONSTRAINT frame_operations_year_number_key UNIQUE (year, number);

CREATE FUNCTION frame_operations_next_number(y integer) RETURNS integer AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('frame-operation-number:' || y));
  RETURN (SELECT COALESCE(MAX(number), 0) + 1 FROM frame_operations WHERE year = y);
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION frame_operations_assign_number() RETURNS trigger AS $$
BEGIN
  NEW.year := frame_operation_year(
    CASE WHEN NEW.status = 'planned' THEN COALESCE(NEW.planned_start, now())
         ELSE now() END);
  NEW.number := frame_operations_next_number(NEW.year);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER frame_operations_assign_number
  BEFORE INSERT ON frame_operations
  FOR EACH ROW EXECUTE FUNCTION frame_operations_assign_number();

CREATE FUNCTION frame_operations_number_fixed() RETURNS trigger AS $$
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

CREATE TRIGGER frame_operations_number_fixed
  BEFORE UPDATE OF year, number, planned_start ON frame_operations
  FOR EACH ROW EXECUTE FUNCTION frame_operations_number_fixed();
