-- Einsätze unter einem Rahmeneinsatz (Backlog 13, Schritt 2): die kleinste
-- Ebene, z. B. ein verletzter Läufer an Kilometer 23. Laufende Nummer je
-- Rahmeneinsatz, eigenes ETB (Einträge in journal_entries mit incident_id),
-- Fahrzeuge aus dem Pool werden zugewiesen. Nie löschbar.
CREATE TABLE incidents (
  id                 uuid PRIMARY KEY,
  frame_operation_id uuid NOT NULL REFERENCES frame_operations (id) ON DELETE RESTRICT,
  number             integer NOT NULL CHECK (number > 0),
  title              text NOT NULL CHECK (length(btrim(title)) > 0),
  keyword            text,
  address            text,
  map_symbol_id      uuid REFERENCES map_symbols (id) ON DELETE SET NULL,
  -- Ob der Einsatz seine Einsatzstelle selbst angelegt hat; nur ein solches
  -- Kartenzeichen verschwindet nach dem Abschluss von der Lagekarte.
  owns_site          boolean NOT NULL DEFAULT false,
  reporter           text,
  reported_at        timestamptz NOT NULL,
  opened_at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  opened_by          text,
  closed_at          timestamptz,
  closed_by          text,
  UNIQUE (frame_operation_id, number),
  -- Für Verweise, die den Rahmeneinsatz mitprüfen (Isolation, siehe unten).
  UNIQUE (id, frame_operation_id)
);

-- Ein Kartenzeichen ist Einsatzstelle höchstens eines offenen Einsatzes.
CREATE UNIQUE INDEX incidents_open_map_symbol_idx ON incidents (map_symbol_id)
  WHERE map_symbol_id IS NOT NULL AND closed_at IS NULL;

CREATE FUNCTION incidents_undeletable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Einsätze lassen sich nicht löschen, nur abschließen.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER incidents_undeletable
  BEFORE DELETE ON incidents
  FOR EACH ROW EXECUTE FUNCTION incidents_undeletable();
CREATE TRIGGER incidents_untruncatable
  BEFORE TRUNCATE ON incidents
  FOR EACH STATEMENT EXECUTE FUNCTION incidents_undeletable();

-- Die Einsatzstelle liegt auf der Lagekarte desselben Rahmeneinsatzes.
CREATE FUNCTION incidents_map_symbol_same_frame() RETURNS trigger AS $$
BEGIN
  IF NEW.map_symbol_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM map_symbols
        WHERE id = NEW.map_symbol_id
          AND frame_operation_id = NEW.frame_operation_id) THEN
    RAISE EXCEPTION 'Die Einsatzstelle gehört zu einem anderen Rahmeneinsatz.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER incidents_map_symbol_same_frame
  BEFORE INSERT OR UPDATE OF map_symbol_id ON incidents
  FOR EACH ROW EXECUTE FUNCTION incidents_map_symbol_same_frame();

-- ETB des Einsatzes: Einträge mit incident_id; ohne ist es das ETB des
-- Rahmeneinsatzes. Die Nummern laufen je ETB lückenlos ab 1. Der
-- zusammengesetzte Fremdschlüssel hält Eintrag und Einsatz im selben
-- Rahmeneinsatz.
ALTER TABLE journal_entries ADD COLUMN incident_id uuid;
ALTER TABLE journal_entries
  ADD CONSTRAINT journal_entries_incident_fkey
    FOREIGN KEY (incident_id, frame_operation_id)
    REFERENCES incidents (id, frame_operation_id) ON DELETE RESTRICT;
ALTER TABLE journal_entries
  DROP CONSTRAINT journal_entries_frame_operation_id_number_key;
CREATE UNIQUE INDEX journal_entries_frame_operation_number_idx
  ON journal_entries (frame_operation_id, number) WHERE incident_id IS NULL;
CREATE UNIQUE INDEX journal_entries_incident_number_idx
  ON journal_entries (incident_id, number) WHERE incident_id IS NOT NULL;

-- Die Meilensteine des Rahmeneinsatzes heißen nach der Umbenennung
-- „rahmeneinsatz-…“; „einsatz-…“ meint ab jetzt den Einsatz.
UPDATE journal_entries SET type = 'rahmeneinsatz-eröffnet'
 WHERE type = 'einsatz-eröffnet';
UPDATE journal_entries SET type = 'rahmeneinsatz-geschlossen'
 WHERE type = 'einsatz-geschlossen';

-- Zuweisung eines Fahrzeugs aus dem Pool an einen Einsatz desselben
-- Rahmeneinsatzes; ohne ist es im Pool.
ALTER TABLE frame_operation_vehicles ADD COLUMN incident_id uuid;
ALTER TABLE frame_operation_vehicles
  ADD CONSTRAINT frame_operation_vehicles_incident_fkey
    FOREIGN KEY (incident_id, frame_operation_id)
    REFERENCES incidents (id, frame_operation_id) ON DELETE RESTRICT;
ALTER TABLE frame_operation_vehicles
  ADD CONSTRAINT frame_operation_vehicles_incident_deployed_check
    CHECK (incident_id IS NULL OR released_at IS NULL);
CREATE INDEX frame_operation_vehicles_incident_idx
  ON frame_operation_vehicles (incident_id) WHERE incident_id IS NOT NULL;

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
    'fahrzeug-zurück-im-pool'));
