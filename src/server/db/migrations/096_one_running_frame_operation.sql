-- Vorbereiten trotz laufendem Einsatz (Andreas, 09.12.2026): Die Sperre aus
-- Migration 095 gilt nur noch zwischen laufenden (aktiven) Rahmeneinsätzen.
-- In einer Vorbereitung lassen sich Fahrzeuge und Helfer einplanen, die
-- gerade anderswo laufen; beim „Dienst eröffnen“ entscheidet die Führung je
-- Fahrzeug und Person, ob sie übernommen werden oder bleiben, wo sie sind.
-- Erst dann darf der Rahmeneinsatz aktiv werden: Das hält der Trigger auf
-- frame_operations.

CREATE OR REPLACE FUNCTION assignments_one_frame_operation() RETURNS trigger
  SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  elsewhere text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM frame_operations
                  WHERE id = NEW.frame_operation_id AND status = 'active') THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('einteilung:' || NEW.user_id, 0));
  SELECT f.name INTO elsewhere
    FROM assignments a JOIN frame_operations f ON f.id = a.frame_operation_id
   WHERE a.user_id = NEW.user_id AND a.ended_at IS NULL
     AND a.frame_operation_id <> NEW.frame_operation_id
     AND f.status = 'active'
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Die Person ist bereits in „%“ eingeteilt.', elsewhere;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION frame_operation_vehicles_one_frame_operation() RETURNS trigger
  SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  elsewhere text;
BEGIN
  IF NEW.vehicle_id IS NULL OR NEW.released_at IS NOT NULL
     OR NOT EXISTS (SELECT 1 FROM frame_operations
                     WHERE id = NEW.frame_operation_id AND status = 'active') THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('fahrzeug:' || NEW.vehicle_id, 0));
  SELECT f.name INTO elsewhere
    FROM frame_operation_vehicles v
    JOIN frame_operations f ON f.id = v.frame_operation_id
   WHERE v.vehicle_id = NEW.vehicle_id AND v.released_at IS NULL
     AND v.frame_operation_id <> NEW.frame_operation_id
     AND f.status = 'active'
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Das Fahrzeug ist bereits in „%“ eingesetzt.', elsewhere
      USING ERRCODE = 'unique_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Aktiv wird ein Rahmeneinsatz nur, wenn keines seiner Fahrzeuge und keine
-- seiner Einteilungen noch in einem anderen laufenden steckt.
CREATE FUNCTION frame_operations_start_guard() RETURNS trigger
  SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  clash text;
BEGIN
  -- Dieselben Sperren wie beim Einsetzen und Einteilen, in fester Reihenfolge.
  PERFORM pg_advisory_xact_lock(hashtextextended('fahrzeug:' || x.vehicle_id, 0))
     FROM (SELECT DISTINCT vehicle_id FROM frame_operation_vehicles
            WHERE frame_operation_id = NEW.id AND released_at IS NULL
              AND vehicle_id IS NOT NULL ORDER BY 1) x;
  PERFORM pg_advisory_xact_lock(hashtextextended('einteilung:' || x.user_id, 0))
     FROM (SELECT DISTINCT user_id FROM assignments
            WHERE frame_operation_id = NEW.id AND ended_at IS NULL ORDER BY 1) x;
  SELECT format('Das Fahrzeug „%s“ ist bereits in „%s“ eingesetzt.', n.call_sign, f.name)
    INTO clash
    FROM frame_operation_vehicles n
    JOIN frame_operation_vehicles e
      ON e.vehicle_id = n.vehicle_id AND e.released_at IS NULL
     AND e.frame_operation_id <> n.frame_operation_id
    JOIN frame_operations f ON f.id = e.frame_operation_id AND f.status = 'active'
   WHERE n.frame_operation_id = NEW.id AND n.released_at IS NULL
   LIMIT 1;
  IF clash IS NULL THEN
    SELECT format('Eine Person ist bereits in „%s“ eingeteilt.', f.name)
      INTO clash
      FROM assignments n
      JOIN assignments e
        ON e.user_id = n.user_id AND e.ended_at IS NULL
       AND e.frame_operation_id <> n.frame_operation_id
      JOIN frame_operations f ON f.id = e.frame_operation_id AND f.status = 'active'
     WHERE n.frame_operation_id = NEW.id AND n.ended_at IS NULL
     LIMIT 1;
  END IF;
  IF clash IS NOT NULL THEN
    RAISE EXCEPTION '%', clash;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER frame_operations_start_guard
  BEFORE UPDATE OF status ON frame_operations
  FOR EACH ROW WHEN (OLD.status = 'planned' AND NEW.status = 'active')
  EXECUTE FUNCTION frame_operations_start_guard();
