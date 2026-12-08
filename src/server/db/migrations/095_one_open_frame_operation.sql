-- Helfer und Fahrzeuge nur in einem Rahmeneinsatz zugleich (Andreas,
-- 08.12.2026): Eine Person ist höchstens in einem offenen (vorbereiteten oder
-- laufenden) Rahmeneinsatz eingeteilt, ein Fahrzeug der Stammdaten höchstens
-- in einem eingesetzt. Fremdfahrzeuge (ohne Stammdaten) zählen nicht.
--
-- Ein eindeutiger Index reicht nicht: Mit dem Abschluss enden die
-- Einteilungen, aber Fahrzeuge bleiben im abgeschlossenen Rahmeneinsatz
-- eingesetzt stehen. Deshalb prüft ein Trigger beim Anlegen, ob es eine offene
-- Zeile in einem anderen offenen Rahmeneinsatz gibt. Die Sperre je Person bzw.
-- Fahrzeug hält gleichzeitige Aufrufe auseinander. Was schon doppelt besteht,
-- bleibt stehen.

CREATE FUNCTION assignments_one_frame_operation() RETURNS trigger
  SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  elsewhere text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('einteilung:' || NEW.user_id, 0));
  SELECT f.name INTO elsewhere
    FROM assignments a JOIN frame_operations f ON f.id = a.frame_operation_id
   WHERE a.user_id = NEW.user_id AND a.ended_at IS NULL
     AND a.frame_operation_id <> NEW.frame_operation_id
     AND f.status <> 'closed'
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Die Person ist bereits in „%“ eingeteilt.', elsewhere;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assignments_one_frame_operation
  BEFORE INSERT ON assignments
  FOR EACH ROW EXECUTE FUNCTION assignments_one_frame_operation();

CREATE FUNCTION frame_operation_vehicles_one_frame_operation() RETURNS trigger
  SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  elsewhere text;
BEGIN
  IF NEW.vehicle_id IS NULL OR NEW.released_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('fahrzeug:' || NEW.vehicle_id, 0));
  SELECT f.name INTO elsewhere
    FROM frame_operation_vehicles v
    JOIN frame_operations f ON f.id = v.frame_operation_id
   WHERE v.vehicle_id = NEW.vehicle_id AND v.released_at IS NULL
     AND v.frame_operation_id <> NEW.frame_operation_id
     AND f.status <> 'closed'
   LIMIT 1;
  IF FOUND THEN
    -- Wie der eindeutige Index je Rahmeneinsatz: „bereits eingesetzt“.
    RAISE EXCEPTION 'Das Fahrzeug ist bereits in „%“ eingesetzt.', elsewhere
      USING ERRCODE = 'unique_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER frame_operation_vehicles_one_frame_operation
  BEFORE INSERT ON frame_operation_vehicles
  FOR EACH ROW EXECUTE FUNCTION frame_operation_vehicles_one_frame_operation();
