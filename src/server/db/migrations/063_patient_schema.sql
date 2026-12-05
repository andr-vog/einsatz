-- Patientenprotokoll (Spezifikation 20), Unterbau: Patientendaten liegen in
-- einem eigenen Schema, an das nur die Rolle des Patientenmoduls kommt
-- (PATIENT_DATABASE_URL, Voraussetzung 3). Die allgemeine Laufzeit-Rolle
-- bekommt hier kein Recht; `grantRuntimeAccess` gibt nur `public` frei.
CREATE SCHEMA patient;
REVOKE ALL ON SCHEMA patient FROM PUBLIC;

-- Ein Patientenprotokoll; die Inhalte folgen mit dem Feldkatalog und liegen
-- verschlüsselt mit dem Schlüssel des Rahmeneinsatzes vor (Voraussetzung 2).
-- Gelöscht wird nur nach Ablauf der Aufbewahrung, durch den Eigentümer; die
-- Rolle des Patientenmoduls darf nicht löschen.
CREATE TABLE patient.records (
  id                 uuid PRIMARY KEY,
  frame_operation_id uuid NOT NULL REFERENCES public.frame_operations (id),
  -- Laufende Nummer je Rahmeneinsatz („P 12“).
  number             integer NOT NULL CHECK (number > 0),
  created_at         timestamptz NOT NULL DEFAULT now(),
  -- Urheber als Momentaufnahme: Nutzername bzw. Stelle und Gerät.
  created_by         text NOT NULL,
  UNIQUE (frame_operation_id, number)
);

-- Nach dem Abschluss des Rahmeneinsatzes schreibt niemand mehr, auch nicht
-- an der App vorbei (Voraussetzung 8). SECURITY DEFINER: Die Rolle des
-- Patientenmoduls braucht so kein Recht an `public.frame_operations`.
-- FOR SHARE wartet auf ein gleichzeitiges Abschließen.
CREATE FUNCTION patient.refuse_closed_frame_operation() RETURNS trigger
  SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM 1 FROM public.frame_operations
    WHERE id = NEW.frame_operation_id AND status <> 'closed' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Der Rahmeneinsatz ist abgeschlossen.' USING ERRCODE = 'EIN01';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER records_closed_guard
  BEFORE INSERT OR UPDATE ON patient.records
  FOR EACH ROW EXECUTE FUNCTION patient.refuse_closed_frame_operation();

-- Nummer, Rahmeneinsatz und Urheber eines Protokolls bleiben.
CREATE FUNCTION patient.record_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.frame_operation_id IS DISTINCT FROM OLD.frame_operation_id
     OR NEW.number IS DISTINCT FROM OLD.number
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'Nummer, Rahmeneinsatz und Urheber eines Patientenprotokolls lassen sich nicht ändern.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER records_fixed
  BEFORE UPDATE ON patient.records
  FOR EACH ROW EXECUTE FUNCTION patient.record_fixed();
