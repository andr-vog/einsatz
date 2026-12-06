-- Übungen (Andreas, 06.12.2026): Ein Rahmeneinsatz lässt sich beim Anlegen
-- als Übung/Test kennzeichnen. Er zählt in einer eigenen Reihe („T-2026-001“),
-- damit die echte Zählung nicht springt, und ein Admin kann ihn samt ETB,
-- Karte und Patientenprotokollen vollständig löschen. Echte Rahmeneinsätze
-- bleiben unlöschbar, auch an der App vorbei: Löschen geht nur über
-- `delete_exercise()` bzw. `patient.purge_exercise()`, die als Eigentümer
-- laufen und nur Übungen annehmen.

ALTER TABLE frame_operations ADD COLUMN exercise boolean NOT NULL DEFAULT false;

-- Eigene Reihe je Jahr für Übungen.
ALTER TABLE frame_operations
  DROP CONSTRAINT frame_operations_year_number_key,
  ADD CONSTRAINT frame_operations_year_number_key UNIQUE (exercise, year, number);

CREATE FUNCTION frame_operations_next_number(y integer, is_exercise boolean)
  RETURNS integer SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(
    CASE WHEN is_exercise THEN 'exercise-number:' ELSE 'frame-operation-number:' END || y));
  RETURN (SELECT COALESCE(MAX(number), 0) + 1 FROM frame_operations
           WHERE year = y AND exercise = is_exercise);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION frame_operations_assign_number() RETURNS trigger AS $$
BEGIN
  NEW.year := frame_operation_year(
    CASE WHEN NEW.status = 'planned' THEN COALESCE(NEW.planned_start, now())
         ELSE now() END);
  NEW.number := frame_operations_next_number(NEW.year, NEW.exercise);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

-- Rahmeneinsätze, die es vor den Übungen schon gab, ohne Patientenprotokoll:
-- Nur sie lassen sich nachträglich als Übung kennzeichnen, etwa ein
-- Testeinsatz, der bisher wie ein echter zählte. Später angelegte sind von
-- Anfang an das eine oder das andere. Die Liste entsteht nur hier.
CREATE TABLE exercise_candidates (
  frame_operation_id uuid PRIMARY KEY
    REFERENCES frame_operations (id) ON DELETE CASCADE
);
INSERT INTO exercise_candidates (frame_operation_id)
  SELECT f.id FROM frame_operations f
   WHERE NOT EXISTS (SELECT 1 FROM patient.records r
                      WHERE r.frame_operation_id = f.id);

CREATE FUNCTION exercise_candidates_fixed() RETURNS trigger
  SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'Welche Rahmeneinsätze sich als Übung kennzeichnen lassen, steht fest.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER exercise_candidates_fixed
  BEFORE INSERT OR UPDATE ON exercise_candidates
  FOR EACH ROW EXECUTE FUNCTION exercise_candidates_fixed();

-- Ob ein Rahmeneinsatz Patientenprotokolle hat. Als Eigentümer, denn die
-- Laufzeit-Rolle kommt nicht an das Schema `patient`.
CREATE FUNCTION frame_operation_has_patient_records(frame_operation uuid)
  RETURNS boolean STABLE SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM patient.records
                  WHERE frame_operation_id = frame_operation);
$$ LANGUAGE sql;

-- Nummer fest wie bisher (Migration 071). Übung oder nicht steht ebenso
-- fest; nur ein Kandidat ohne Patientenprotokoll wird einmal zur Übung und
-- bekommt dann eine Nummer der Übungsreihe. Seine bisherige Nummer wird frei.
CREATE OR REPLACE FUNCTION frame_operations_number_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.year IS DISTINCT FROM OLD.year OR NEW.number IS DISTINCT FROM OLD.number THEN
    RAISE EXCEPTION 'Die Nummer eines Rahmeneinsatzes lässt sich nicht ändern.';
  END IF;
  IF NEW.exercise IS DISTINCT FROM OLD.exercise THEN
    IF OLD.exercise
       OR NOT EXISTS (SELECT 1 FROM exercise_candidates
                       WHERE frame_operation_id = OLD.id) THEN
      RAISE EXCEPTION 'Ob ein Rahmeneinsatz eine Übung ist, lässt sich nicht ändern.';
    END IF;
    IF frame_operation_has_patient_records(OLD.id) THEN
      RAISE EXCEPTION 'Ein Rahmeneinsatz mit Patientenprotokollen lässt sich nicht als Übung kennzeichnen.';
    END IF;
    NEW.number := frame_operations_next_number(OLD.year, true);
    RETURN NEW;
  END IF;
  IF OLD.status = 'planned' AND NEW.status = 'planned'
     AND NEW.planned_start IS NOT NULL
     AND frame_operation_year(NEW.planned_start) <> OLD.year THEN
    NEW.year := frame_operation_year(NEW.planned_start);
    NEW.number := frame_operations_next_number(NEW.year, OLD.exercise);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

DROP TRIGGER frame_operations_number_fixed ON frame_operations;
CREATE TRIGGER frame_operations_number_fixed
  BEFORE UPDATE OF year, number, planned_start, exercise ON frame_operations
  FOR EACH ROW EXECUTE FUNCTION frame_operations_number_fixed();

DROP FUNCTION frame_operations_next_number(integer);

-- Ob gerade die Übung `frame_operation` gelöscht wird: nur innerhalb von
-- `delete_exercise()`/`patient.purge_exercise()`, die als Eigentümer laufen
-- und die Einstellung setzen. Die Laufzeit-Rolle kann die Einstellung zwar
-- auch setzen, ist aber nicht Eigentümer; so löscht sie nichts an diesen
-- Funktionen vorbei. Absichtlich SECURITY INVOKER: `current_user` ist hier
-- der, der löscht.
CREATE FUNCTION exercise_deletion(frame_operation uuid) RETURNS boolean
  STABLE SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF current_setting('einsatz.exercise_deletion', true) IS DISTINCT FROM frame_operation::text
     OR NOT pg_has_role(current_user,
          (SELECT relowner FROM pg_class WHERE oid = 'public.frame_operations'::regclass),
          'MEMBER') THEN
    RETURN false;
  END IF;
  RETURN EXISTS (SELECT 1 FROM frame_operations
                  WHERE id = frame_operation AND exercise);
END;
$$ LANGUAGE plpgsql;

-- Die Schutz-Trigger lassen genau dieses Löschen durch.
CREATE OR REPLACE FUNCTION frame_operations_undeletable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND exercise_deletion(OLD.id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Rahmeneinsätze lassen sich nicht löschen; einen versehentlich angelegten Rahmeneinsatz leer abschließen.';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION journal_undeletable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND (NOT EXISTS (SELECT 1 FROM frame_operations WHERE id = OLD.frame_operation_id)
          OR exercise_deletion(OLD.frame_operation_id)) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Das ETB lässt sich nicht löschen oder umschreiben, nur korrigieren oder annullieren.';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION frame_operation_vehicles_undeletable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND (NOT EXISTS (SELECT 1 FROM frame_operations WHERE id = OLD.frame_operation_id)
          OR exercise_deletion(OLD.frame_operation_id)) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Eingesetzte Fahrzeuge lassen sich nicht löschen, nur herauslösen.';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION staging_stays_undeletable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND (NOT EXISTS (SELECT 1 FROM frame_operations WHERE id = OLD.frame_operation_id)
          OR exercise_deletion(OLD.frame_operation_id)) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Aufenthalte im Bereitstellungsraum lassen sich nicht löschen.';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION incidents_undeletable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND exercise_deletion(OLD.frame_operation_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Einsätze lassen sich nicht löschen, nur abschließen.';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION sections_undeletable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND exercise_deletion(OLD.frame_operation_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Abschnitte lassen sich nicht löschen.';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION frame_operation_log_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND exercise_deletion(OLD.frame_operation_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Das technische Einsatzprotokoll ist nicht änderbar.';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION frame_operation_archives_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND exercise_deletion(OLD.frame_operation_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Das Archiv eines Rahmeneinsatzes ist nicht änderbar.';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

-- Löscht die Übung `frame_operation` mit allem, was an ihr hängt: ETB mit
-- Fassungen, Einsätze, Abschnitte, Karte, Fahrzeuge, Stellen, Geräte,
-- Ansichtslinks, technisches Einsatzprotokoll und Archiv. Patientenprotokolle
-- löscht vorher `patient.purge_exercise()`, die Bilder der Overlays danach
-- die App.
CREATE FUNCTION delete_exercise(frame_operation uuid) RETURNS void
  SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  is_exercise boolean;
BEGIN
  SELECT f.exercise INTO is_exercise FROM frame_operations f
   WHERE f.id = frame_operation FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Den Rahmeneinsatz gibt es nicht.' USING ERRCODE = 'EIN02';
  END IF;
  IF NOT is_exercise THEN
    RAISE EXCEPTION 'Nur Übungen lassen sich löschen.' USING ERRCODE = 'EIN02';
  END IF;
  IF EXISTS (SELECT 1 FROM patient.records r WHERE r.frame_operation_id = frame_operation) THEN
    RAISE EXCEPTION 'Die Übung hat noch Patientenprotokolle.' USING ERRCODE = 'EIN02';
  END IF;
  PERFORM set_config('einsatz.exercise_deletion', frame_operation::text, true);
  DELETE FROM staging_stays s WHERE s.frame_operation_id = frame_operation;
  DELETE FROM journal_entries j WHERE j.frame_operation_id = frame_operation;
  DELETE FROM frame_operation_vehicles v WHERE v.frame_operation_id = frame_operation;
  DELETE FROM incidents i WHERE i.frame_operation_id = frame_operation;
  DELETE FROM sections s WHERE s.frame_operation_id = frame_operation;
  DELETE FROM frame_operation_log l WHERE l.frame_operation_id = frame_operation;
  DELETE FROM frame_operation_members m WHERE m.frame_operation_id = frame_operation;
  DELETE FROM frame_operation_archives a WHERE a.frame_operation_id = frame_operation;
  DELETE FROM frame_operations f WHERE f.id = frame_operation;
  PERFORM set_config('einsatz.exercise_deletion', '', true);
END;
$$ LANGUAGE plpgsql;

REVOKE ALL ON FUNCTION delete_exercise(uuid) FROM PUBLIC;

-- Patientenprotokolle: löschen nach Ablauf der Aufbewahrung wie bisher, und
-- die einer Übung, wenn `patient.purge_exercise()` sie löscht.
CREATE FUNCTION patient.deletable(record uuid) RETURNS boolean
  STABLE SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  frame_operation uuid;
BEGIN
  IF patient.retention_expired(record) THEN
    RETURN true;
  END IF;
  SELECT r.frame_operation_id INTO frame_operation
    FROM patient.records r WHERE r.id = record;
  RETURN frame_operation IS NOT NULL AND public.exercise_deletion(frame_operation);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION patient.append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND patient.deletable(OLD.record_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Werte und Nachträge eines Patientenprotokolls sind nicht änderbar.';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION patient.read_log_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND patient.deletable(OLD.record_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Das Lesezugriffs-Protokoll ist nicht änderbar.';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION patient.record_undeletable() RETURNS trigger AS $$
BEGIN
  IF patient.deletable(OLD.id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Ein Patientenprotokoll lässt sich erst nach Ablauf der Aufbewahrung löschen.';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

-- Löscht alle Patientenprotokolle der Übung `frame_operation` mit Werten,
-- Verlauf, Versorgungskette, Nachträgen, PDF/A und Lesezugriffs-Protokoll.
-- Danach vernichtet die App den Schlüssel der Übung. Liefert die Zahl.
CREATE FUNCTION patient.purge_exercise(frame_operation uuid) RETURNS integer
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
  DELETE FROM patient.record_holders WHERE record_id = ANY (purged);
  DELETE FROM patient.record_addenda WHERE record_id = ANY (purged);
  DELETE FROM patient.record_archives WHERE record_id = ANY (purged);
  DELETE FROM patient.records WHERE id = ANY (purged);
  PERFORM set_config('einsatz.exercise_deletion', '', true);
  RETURN cardinality(purged);
END;
$$ LANGUAGE plpgsql;

REVOKE ALL ON FUNCTION patient.purge_exercise(uuid) FROM PUBLIC;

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
    'als-übung-gekennzeichnet'));

ALTER TABLE system_log DROP CONSTRAINT system_log_kind_check;
ALTER TABLE system_log ADD CONSTRAINT system_log_kind_check
  CHECK (kind IN (
    'fahrzeug-angelegt',
    'fahrzeug-geändert',
    'fahrzeug-deaktiviert',
    'fahrzeug-reaktiviert',
    'fahrzeugart-angelegt',
    'fahrzeugart-geändert',
    'fahrzeugart-deaktiviert',
    'fahrzeugart-reaktiviert',
    'gliederung-angelegt',
    'gliederung-geändert',
    'gliederung-deaktiviert',
    'gliederung-reaktiviert',
    'anmeldung-erfolgreich',
    'anmeldung-fehlgeschlagen',
    'anmeldung-gesperrt',
    'nutzer-angelegt',
    'nutzer-rolle-geändert',
    'nutzer-passwort-zurückgesetzt',
    'nutzer-passwort-geändert',
    'nutzer-deaktiviert',
    'nutzer-reaktiviert',
    'nutzer-gelöscht',
    'nutzer-entsperrt',
    'nutzer-passkey-hinzugefügt',
    'nutzer-passkey-entfernt',
    'nutzer-einrichtungslink-erzeugt',
    'nutzer-einrichtungslink-widerrufen',
    '2fa-eingerichtet',
    '2fa-abgeschaltet',
    '2fa-zurückgesetzt',
    'wiederherstellungscodes-erzeugt',
    'wiederherstellungscode-genutzt',
    'einstellung-geändert',
    'patientenauskunft',
    'aktualisierung-angefordert',
    'übung-gekennzeichnet',
    'übung-gelöscht'));
