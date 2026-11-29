-- Abschnitte (Backlog 13, Schritt 3): eine reine Gruppierung der Einsätze
-- eines Rahmeneinsatzes, z. B. ein Streckenabschnitt; ohne Leitung und ohne
-- Bereich auf der Karte. Der Name ist je Rahmeneinsatz eindeutig ohne
-- Rücksicht auf Groß- und Kleinschreibung. Nie löschbar.
CREATE TABLE sections (
  id                 uuid PRIMARY KEY,
  frame_operation_id uuid NOT NULL REFERENCES frame_operations (id) ON DELETE RESTRICT,
  name               text NOT NULL CHECK (length(btrim(name)) > 0),
  created_at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- Für Verweise, die den Rahmeneinsatz mitprüfen (Isolation).
  UNIQUE (id, frame_operation_id)
);

CREATE UNIQUE INDEX sections_frame_operation_name_idx
  ON sections (frame_operation_id, lower(name));

CREATE FUNCTION sections_undeletable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Abschnitte lassen sich nicht löschen.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER sections_undeletable
  BEFORE DELETE ON sections
  FOR EACH ROW EXECUTE FUNCTION sections_undeletable();
CREATE TRIGGER sections_untruncatable
  BEFORE TRUNCATE ON sections
  FOR EACH STATEMENT EXECUTE FUNCTION sections_undeletable();

-- Ein Einsatz gehört optional zu einem Abschnitt desselben Rahmeneinsatzes.
ALTER TABLE incidents ADD COLUMN section_id uuid;
ALTER TABLE incidents
  ADD CONSTRAINT incidents_section_fkey
    FOREIGN KEY (section_id, frame_operation_id)
    REFERENCES sections (id, frame_operation_id) ON DELETE RESTRICT;
CREATE INDEX incidents_section_idx ON incidents (section_id)
  WHERE section_id IS NOT NULL;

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
    'abschnitt-umbenannt'));
