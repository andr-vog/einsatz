-- Nachtrag nach Abschluss (Spezifikation 27, Entscheidung 1 B): Ein Eintrag,
-- den ein Gerät offline vor dem Abschluss erfasst hat, wird bis 24 Stunden
-- danach noch angenommen.
--
-- - `journal_entries.after_close`: Der Eintrag kam erst nach dem Abschluss
--   (des Rahmeneinsatzes bzw. seines Einsatzes) an. Er gehört zum Eintrag und
--   ändert sich nie.
-- - `frame_operation_archives.version`: Kommt nach dem Archiv noch ein
--   Eintrag an, entsteht eine weitere Fassung des Archivs; die früheren
--   bleiben unverändert stehen. `content_as_of`: bis wann die Fassung das ETB
--   enthält; was danach einging, fehlt ihr.

ALTER TABLE journal_entries
  ADD COLUMN after_close boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION journal_entry_fixed() RETURNS trigger
  SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.frame_operation_id IS DISTINCT FROM OLD.frame_operation_id
     OR NEW.number IS DISTINCT FROM OLD.number
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.incident_id IS DISTINCT FROM OLD.incident_id
     OR NEW.client_id IS DISTINCT FROM OLD.client_id
     OR NEW.recorded_at IS DISTINCT FROM OLD.recorded_at
     OR NEW.after_close IS DISTINCT FROM OLD.after_close
     OR (OLD.state = 'annulliert' AND NEW IS DISTINCT FROM OLD) THEN
    RAISE EXCEPTION 'Das ETB lässt sich nicht löschen oder umschreiben, nur korrigieren oder annullieren.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

ALTER TABLE frame_operation_archives
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  ADD COLUMN content_as_of timestamptz;
ALTER TABLE frame_operation_archives
  DROP CONSTRAINT frame_operation_archives_pkey;
ALTER TABLE frame_operation_archives
  ADD PRIMARY KEY (frame_operation_id, version);
