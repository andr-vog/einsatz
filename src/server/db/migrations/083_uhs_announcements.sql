-- UHS-Modul (Spezifikation 22), Etappe 3: Ankündigung aus dem Fahrzeug.
-- Ein Helfergerät, das ein offenes Protokoll führt, meldet einer UHS den
-- Patienten, der gleich kommt: Ziel-UHS, wer meldet (Fahrzeug oder Helfer)
-- und wann er ca. eintrifft, ohne Gesundheitsdaten. Erledigt ist sie beim
-- Lesen von selbst, sobald ein anderer das Protokoll führt oder es
-- abgeschlossen ist; `withdrawn_at` setzt nur das Zurückziehen oder eine
-- neue Ankündigung desselben Protokolls.

CREATE TABLE patient.record_announcements (
  id           uuid PRIMARY KEY,
  record_id    uuid NOT NULL REFERENCES patient.records (id),
  station_id   uuid NOT NULL REFERENCES public.stations (id),
  source       text NOT NULL CHECK (btrim(source) <> '' AND length(source) <= 120),
  announced_by text NOT NULL CHECK (btrim(announced_by) <> ''),
  announced_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expected_at  timestamptz,
  withdrawn_at timestamptz,
  CHECK (expected_at IS NULL OR expected_at >= announced_at),
  CHECK (withdrawn_at IS NULL OR withdrawn_at >= announced_at)
);

CREATE UNIQUE INDEX record_announcements_current_idx
  ON patient.record_announcements (record_id) WHERE withdrawn_at IS NULL;
CREATE INDEX record_announcements_station_idx
  ON patient.record_announcements (station_id) WHERE withdrawn_at IS NULL;

CREATE TRIGGER record_announcements_closed_guard
  BEFORE INSERT ON patient.record_announcements
  FOR EACH ROW EXECUTE FUNCTION patient.refuse_closed_record();

CREATE FUNCTION patient.record_announcement_fixed() RETURNS trigger
  SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF OLD.withdrawn_at IS NOT NULL
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.record_id IS DISTINCT FROM OLD.record_id
     OR NEW.station_id IS DISTINCT FROM OLD.station_id
     OR NEW.source IS DISTINCT FROM OLD.source
     OR NEW.announced_by IS DISTINCT FROM OLD.announced_by
     OR NEW.announced_at IS DISTINCT FROM OLD.announced_at
     OR NEW.expected_at IS DISTINCT FROM OLD.expected_at THEN
    RAISE EXCEPTION 'Die Ankündigung eines Patientenprotokolls ist nicht änderbar.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER record_announcements_fixed
  BEFORE UPDATE ON patient.record_announcements
  FOR EACH ROW EXECUTE FUNCTION patient.record_announcement_fixed();
CREATE TRIGGER record_announcements_undeletable
  BEFORE DELETE ON patient.record_announcements
  FOR EACH ROW EXECUTE FUNCTION patient.append_only();
CREATE TRIGGER record_announcements_untruncatable
  BEFORE TRUNCATE ON patient.record_announcements
  FOR EACH STATEMENT EXECUTE FUNCTION patient.append_only();

-- Löschen nach Ablauf der Aufbewahrung und von Übungen nimmt die Ankündigungen mit.
CREATE OR REPLACE FUNCTION patient.purge_expired()
  RETURNS TABLE (frame_operation_id uuid, records integer)
  SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  expired uuid[];
  purged uuid[];
BEGIN
  SELECT coalesce(array_agg(f.id ORDER BY f.closed_at, f.id), '{}') INTO expired
    FROM public.frame_operations f
   WHERE f.status = 'closed' AND f.closed_at < now() - interval '10 years';
  SELECT coalesce(array_agg(r.id), '{}') INTO purged
    FROM patient.records r WHERE r.frame_operation_id = ANY (expired);
  RETURN QUERY
    SELECT e.id,
           (SELECT count(*)::integer FROM patient.records r
             WHERE r.frame_operation_id = e.id)
      FROM unnest(expired) WITH ORDINALITY AS e(id, n)
     ORDER BY e.n;
  DELETE FROM patient.read_log WHERE record_id = ANY (purged);
  DELETE FROM patient.record_values WHERE record_id = ANY (purged);
  DELETE FROM patient.record_placements WHERE record_id = ANY (purged);
  DELETE FROM patient.record_announcements WHERE record_id = ANY (purged);
  DELETE FROM patient.record_holders WHERE record_id = ANY (purged);
  DELETE FROM patient.record_addenda WHERE record_id = ANY (purged);
  DELETE FROM patient.record_archives WHERE record_id = ANY (purged);
  DELETE FROM patient.records WHERE id = ANY (purged);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION patient.purge_exercise(frame_operation uuid) RETURNS integer
  SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  purged uuid[];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.frame_operations f
                  WHERE f.id = frame_operation AND f.exercise) THEN
    RAISE EXCEPTION 'Nur Patientenprotokolle einer Übung lassen sich so löschen.' USING ERRCODE = 'EIN02';
  END IF;
  PERFORM set_config('einsatz.exercise_deletion', frame_operation::text, true);
  SELECT coalesce(array_agg(r.id), '{}') INTO purged
    FROM patient.records r WHERE r.frame_operation_id = frame_operation;
  DELETE FROM patient.read_log WHERE record_id = ANY (purged);
  DELETE FROM patient.record_values WHERE record_id = ANY (purged);
  DELETE FROM patient.record_placements WHERE record_id = ANY (purged);
  DELETE FROM patient.record_announcements WHERE record_id = ANY (purged);
  DELETE FROM patient.record_holders WHERE record_id = ANY (purged);
  DELETE FROM patient.record_addenda WHERE record_id = ANY (purged);
  DELETE FROM patient.record_archives WHERE record_id = ANY (purged);
  DELETE FROM patient.records WHERE id = ANY (purged);
  PERFORM set_config('einsatz.exercise_deletion', '', true);
  RETURN cardinality(purged);
END;
$$ LANGUAGE plpgsql;

-- Die Einsatzleitung beendet einen Einsatz mit „an UHS übergeben“ (Andreas,
-- 06.12.2026): Die UHS sieht ihn unter „Angekündigt“, bis sie ihn als
-- erledigt markiert. Keine Patientendaten, nur Einsatz und Fahrzeuge.
ALTER TABLE incidents
  ADD COLUMN handed_to_station_id uuid REFERENCES stations (id),
  ADD COLUMN handed_vehicles      text,
  ADD COLUMN uhs_done_at          timestamptz,
  ADD COLUMN uhs_done_by          text,
  ADD CONSTRAINT incidents_handover_check CHECK (
    (handed_to_station_id IS NOT NULL OR
       (handed_vehicles IS NULL AND uhs_done_at IS NULL))
    AND (uhs_done_at IS NULL) = (uhs_done_by IS NULL)
    AND (handed_to_station_id IS NULL OR closed_at IS NOT NULL));

CREATE INDEX incidents_handed_open_idx ON incidents (handed_to_station_id)
  WHERE handed_to_station_id IS NOT NULL AND uhs_done_at IS NULL;

CREATE FUNCTION incidents_handover_uhs() RETURNS trigger
  SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.handed_to_station_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM stations s
        WHERE s.id = NEW.handed_to_station_id
          AND s.frame_operation_id = NEW.frame_operation_id
          AND s.kind = 'uhs') THEN
    RAISE EXCEPTION 'Übergeben lässt sich nur an eine UHS des Rahmeneinsatzes.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER incidents_handover_uhs
  BEFORE INSERT OR UPDATE OF handed_to_station_id ON incidents
  FOR EACH ROW EXECUTE FUNCTION incidents_handover_uhs();
