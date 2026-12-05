-- Jeder Rahmeneinsatz bekommt eine eindeutige Nummer aus Jahr und laufender
-- Nummer im Jahr, angezeigt als „2026-014“ (Andreas, 05.12.2026). Damit sind
-- „P 12“ und „E 3“ zusammen mit ihr eindeutig: „2026-014 / P 12“. Das Jahr ist
-- das der Anlage (deutsche Zeit); die Nummer vergibt die Datenbank beim
-- Anlegen und ändert sie nie.
ALTER TABLE frame_operations
  ADD COLUMN year integer,
  ADD COLUMN number integer;

-- Bestand: je Jahr in der Reihenfolge des Beginns.
WITH numbered AS (
  SELECT id,
         extract(year FROM started_at AT TIME ZONE 'Europe/Berlin')::integer AS y,
         row_number() OVER (
           PARTITION BY extract(year FROM started_at AT TIME ZONE 'Europe/Berlin')
           ORDER BY started_at, id) AS n
    FROM frame_operations
)
UPDATE frame_operations o SET year = numbered.y, number = numbered.n
  FROM numbered WHERE numbered.id = o.id;

ALTER TABLE frame_operations
  ALTER COLUMN year SET NOT NULL,
  ALTER COLUMN number SET NOT NULL,
  ADD CONSTRAINT frame_operations_number_check CHECK (number > 0),
  ADD CONSTRAINT frame_operations_year_number_key UNIQUE (year, number);

CREATE FUNCTION frame_operations_assign_number() RETURNS trigger AS $$
BEGIN
  NEW.year := extract(year FROM now() AT TIME ZONE 'Europe/Berlin')::integer;
  PERFORM pg_advisory_xact_lock(hashtext('frame-operation-number:' || NEW.year));
  SELECT COALESCE(MAX(number), 0) + 1 INTO NEW.number
    FROM frame_operations WHERE year = NEW.year;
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
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER frame_operations_number_fixed
  BEFORE UPDATE OF year, number ON frame_operations
  FOR EACH ROW EXECUTE FUNCTION frame_operations_number_fixed();
