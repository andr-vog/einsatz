-- UHS-Modul mit Bereichen (Spezifikation 22, Etappe 1): Eine UHS gliedert
-- sich in UHS-Bereiche (Sichtung, Behandlung liegend …) mit optionaler Zahl
-- an Plätzen und Farbe. Die Bereiche einer neuen UHS kommen aus einer
-- Standardvorlage im Admin; danach pflegt sie die UHS selbst. Ein Bereich
-- wird nie gelöscht, nur stillgelegt.
--
-- Welcher Patient in welchem Bereich liegt (Belegung), ist eine Aussage über
-- den Patienten und liegt deshalb im Schema `patient`, nur anhängend wie die
-- Versorgungskette. Ein offenes Protokoll, das eine UHS führt und dort noch
-- keinen Bereich hat, steht im „Eingang“; das ergibt sich beim Lesen.

CREATE TABLE uhs_section_templates (
  id       uuid PRIMARY KEY,
  position integer NOT NULL,
  name     text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 60),
  places   integer CHECK (places BETWEEN 1 AND 999),
  color    text CHECK (color IN ('red', 'orange', 'yellow', 'green', 'blue', 'violet', 'gray'))
);

CREATE UNIQUE INDEX uhs_section_templates_name_idx
  ON uhs_section_templates (lower(btrim(name)));

INSERT INTO uhs_section_templates (id, position, name, places, color) VALUES
  ('5c0f3a51-0d0e-4a5e-9b0e-2d1c5b2a0001', 1, 'Sichtung', NULL, 'gray'),
  ('5c0f3a51-0d0e-4a5e-9b0e-2d1c5b2a0002', 2, 'Behandlung liegend', 4, 'red'),
  ('5c0f3a51-0d0e-4a5e-9b0e-2d1c5b2a0003', 3, 'Behandlung sitzend', 6, 'yellow'),
  ('5c0f3a51-0d0e-4a5e-9b0e-2d1c5b2a0004', 4, 'Beobachtung', NULL, 'green'),
  ('5c0f3a51-0d0e-4a5e-9b0e-2d1c5b2a0005', 5, 'Abtransport', NULL, 'blue');

CREATE TABLE uhs_sections (
  id                 uuid PRIMARY KEY,
  frame_operation_id uuid NOT NULL REFERENCES frame_operations (id) ON DELETE CASCADE,
  station_id         uuid NOT NULL REFERENCES stations (id) ON DELETE CASCADE,
  position           integer NOT NULL,
  name               text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 60),
  places             integer CHECK (places BETWEEN 1 AND 999),
  color              text CHECK (color IN ('red', 'orange', 'yellow', 'green', 'blue', 'violet', 'gray')),
  created_at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by         text NOT NULL CHECK (btrim(created_by) <> ''),
  retired_at         timestamptz,
  retired_by         text,
  CHECK ((retired_at IS NULL) = (retired_by IS NULL))
);

-- Der Name ist unter den nicht stillgelegten Bereichen einer UHS eindeutig.
CREATE UNIQUE INDEX uhs_sections_name_idx
  ON uhs_sections (station_id, lower(btrim(name))) WHERE retired_at IS NULL;
CREATE INDEX uhs_sections_frame_operation_idx ON uhs_sections (frame_operation_id);

-- Die Stelle gehört zum Rahmeneinsatz und ist eine UHS; ein abgeschlossener
-- Rahmeneinsatz ändert nichts mehr; stillgelegt bleibt stillgelegt; Stelle,
-- Rahmeneinsatz und Urheber bleiben.
CREATE FUNCTION uhs_sections_guard() RETURNS trigger
  SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM stations s
                  WHERE s.id = NEW.station_id
                    AND s.frame_operation_id = NEW.frame_operation_id
                    AND s.kind = 'uhs') THEN
    RAISE EXCEPTION 'Bereiche gibt es nur an einer UHS des Rahmeneinsatzes.';
  END IF;
  PERFORM 1 FROM frame_operations f
    WHERE f.id = NEW.frame_operation_id AND f.status <> 'closed' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Der Rahmeneinsatz ist abgeschlossen.' USING ERRCODE = 'EIN01';
  END IF;
  IF TG_OP = 'UPDATE' AND (
       NEW.id IS DISTINCT FROM OLD.id
       OR NEW.frame_operation_id IS DISTINCT FROM OLD.frame_operation_id
       OR NEW.station_id IS DISTINCT FROM OLD.station_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR OLD.retired_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Ein stillgelegter Bereich bleibt, wie er ist; UHS und Urheber eines Bereichs bleiben.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER uhs_sections_guard
  BEFORE INSERT OR UPDATE ON uhs_sections
  FOR EACH ROW EXECUTE FUNCTION uhs_sections_guard();

-- Nicht löschbar; nur mit der Stelle bzw. der Übung, an der er hängt.
CREATE FUNCTION uhs_sections_undeletable() RETURNS trigger
  SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM stations WHERE id = OLD.station_id)
     OR exercise_deletion(OLD.frame_operation_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'UHS-Bereiche lassen sich nicht löschen, nur stilllegen.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER uhs_sections_undeletable
  BEFORE DELETE ON uhs_sections
  FOR EACH ROW EXECUTE FUNCTION uhs_sections_undeletable();

-- Eine neue UHS (oder eine Stelle, die zur UHS wird) bekommt die Bereiche
-- der Standardvorlage, sofern sie noch keine hat.
CREATE FUNCTION stations_uhs_sections_from_template() RETURNS trigger
  SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.kind = 'uhs'
     AND NOT EXISTS (SELECT 1 FROM uhs_sections WHERE station_id = NEW.id)
     AND EXISTS (SELECT 1 FROM frame_operations f
                  WHERE f.id = NEW.frame_operation_id AND f.status <> 'closed') THEN
    INSERT INTO uhs_sections
      (id, frame_operation_id, station_id, position, name, places, color, created_by)
    SELECT gen_random_uuid(), NEW.frame_operation_id, NEW.id, t.position,
           t.name, t.places, t.color, 'Standardvorlage'
      FROM uhs_section_templates t;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER stations_uhs_sections_from_template
  AFTER INSERT OR UPDATE OF kind ON stations
  FOR EACH ROW EXECUTE FUNCTION stations_uhs_sections_from_template();

-- Bestehende UHS laufender Rahmeneinsätze bekommen die Vorlage auch.
INSERT INTO uhs_sections
  (id, frame_operation_id, station_id, position, name, places, color, created_by)
SELECT gen_random_uuid(), s.frame_operation_id, s.id, t.position, t.name,
       t.places, t.color, 'Standardvorlage'
  FROM stations s
  JOIN frame_operations f ON f.id = s.frame_operation_id AND f.status <> 'closed'
  CROSS JOIN uhs_section_templates t
 WHERE s.kind = 'uhs';

-- Belegung: ein Abschnitt je Protokoll, UHS und Bereich. `until` setzt erst
-- die Verlegung, das Zurücklegen in den Eingang oder nie (dann endet die
-- Belegung mit der Übergabe oder dem Abschluss des Protokolls).
CREATE TABLE patient.record_placements (
  id         uuid PRIMARY KEY,
  record_id  uuid NOT NULL REFERENCES patient.records (id),
  station_id uuid NOT NULL REFERENCES public.stations (id),
  section_id uuid NOT NULL REFERENCES public.uhs_sections (id),
  since      timestamptz NOT NULL DEFAULT clock_timestamp(),
  until      timestamptz,
  placed_by  text NOT NULL CHECK (btrim(placed_by) <> ''),
  CHECK (until IS NULL OR until >= since)
);

CREATE UNIQUE INDEX record_placements_current_idx
  ON patient.record_placements (record_id) WHERE until IS NULL;
CREATE INDEX record_placements_station_idx
  ON patient.record_placements (station_id, until);

CREATE TRIGGER record_placements_closed_guard
  BEFORE INSERT ON patient.record_placements
  FOR EACH ROW EXECUTE FUNCTION patient.refuse_closed_record();

CREATE FUNCTION patient.record_placement_fixed() RETURNS trigger
  SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF OLD.until IS NOT NULL
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.record_id IS DISTINCT FROM OLD.record_id
     OR NEW.station_id IS DISTINCT FROM OLD.station_id
     OR NEW.section_id IS DISTINCT FROM OLD.section_id
     OR NEW.since IS DISTINCT FROM OLD.since
     OR NEW.placed_by IS DISTINCT FROM OLD.placed_by THEN
    RAISE EXCEPTION 'Die Belegung eines Patientenprotokolls ist nicht änderbar.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER record_placements_fixed
  BEFORE UPDATE ON patient.record_placements
  FOR EACH ROW EXECUTE FUNCTION patient.record_placement_fixed();
CREATE TRIGGER record_placements_undeletable
  BEFORE DELETE ON patient.record_placements
  FOR EACH ROW EXECUTE FUNCTION patient.append_only();
CREATE TRIGGER record_placements_untruncatable
  BEFORE TRUNCATE ON patient.record_placements
  FOR EACH STATEMENT EXECUTE FUNCTION patient.append_only();

-- Löschen nach Ablauf der Aufbewahrung und von Übungen nimmt die Belegung mit.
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
  DELETE FROM patient.record_holders WHERE record_id = ANY (purged);
  DELETE FROM patient.record_addenda WHERE record_id = ANY (purged);
  DELETE FROM patient.record_archives WHERE record_id = ANY (purged);
  DELETE FROM patient.records WHERE id = ANY (purged);
  PERFORM set_config('einsatz.exercise_deletion', '', true);
  RETURN cardinality(purged);
END;
$$ LANGUAGE plpgsql;

ALTER TABLE frame_operation_log DROP CONSTRAINT frame_operation_log_kind_check;
ALTER TABLE frame_operation_log ADD CONSTRAINT frame_operation_log_kind_check
  CHECK (kind IN (
    'gerätelinks-eingeschaltet',
    'gerätelinks-ausgeschaltet',
    'traccar-zugeordnet',
    'traccar-gelöst',
    'traccar-veraltet',
    'traccar-live',
    'mitarbeit-zugewiesen',
    'mitarbeit-entzogen',
    'fahrzeug-eingesetzt',
    'fahrzeug-herausgelöst',
    'fahrzeugstatus',
    'sprechwunsch',
    'sprechwunsch-quittiert',
    'besatzung-geändert',
    'fahrzeug-verknüpft',
    'fahrzeug-verknüpfung-gelöst',
    'einsatz-eröffnet',
    'einsatz-geändert',
    'einsatz-abgeschlossen',
    'einsatz-wieder-geöffnet',
    'fahrzeug-zugewiesen',
    'fahrzeug-zurück-im-pool',
    'abschnitt-angelegt',
    'abschnitt-umbenannt',
    'dienst-vorbereitet',
    'dienst-eröffnet',
    'dienst-nicht-durchgeführt',
    'stelle-angelegt',
    'stelle-umbenannt',
    'geplanter-beginn-geändert',
    'zum-rahmeneinsatz-erweitert',
    'archiv-erzeugt',
    'archiv-fehlgeschlagen',
    'fahrzeug-angenommen',
    'fahrzeug-abgegangen',
    'stelle-verknüpft',
    'stelle-verknüpfung-gelöst',
    'raumcode-erzeugt',
    'raumgerät-angemeldet',
    'raumgeräte-abgemeldet',
    'ansichtslink-erzeugt',
    'ansichtslink-widerrufen',
    'uhs-code-erzeugt',
    'helfercode-erzeugt',
    'patientengerät-angemeldet',
    'patientengerät-abgemeldet',
    'patientenprotokoll-angelegt',
    'patientenprotokoll-übergeben',
    'patientenprotokoll-abgeschlossen',
    'patientenprotokolle-abgelegt',
    'patientenablage-fehlgeschlagen',
    'patientenprotokolle-gelöscht',
    'patientenprotokoll-konfiguriert',
    'als-übung-gekennzeichnet',
    'archiv-versendet',
    'archiv-versand-fehlgeschlagen',
    'uhs-bereich-angelegt',
    'uhs-bereich-geändert',
    'uhs-bereich-stillgelegt'));
