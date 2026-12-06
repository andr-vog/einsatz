-- Fahrzeugspuren (Andreas' Backlog, 06.12.2026): Die App hält die Positionen
-- aus Traccar selbst fest, statt sich auf dessen Historie zu verlassen. Je
-- Kartenzeichen mit Traccar-Gerät ein Punkt, wenn es sich mindestens 25 m
-- bewegt hat oder 5 Minuten vergangen sind. Die Bezeichnung des Zeichens
-- steht als Momentaufnahme dabei: Die Spur bleibt, auch wenn das Zeichen
-- gelöscht oder umbenannt wird. Wie das technische Einsatzprotokoll nur
-- anhängen; gelöscht wird eine Spur nur mit einer Übung.

CREATE TABLE track_points (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  frame_operation_id uuid NOT NULL REFERENCES frame_operations (id) ON DELETE CASCADE,
  map_symbol_id      uuid NOT NULL,
  traccar_device_id  integer NOT NULL,
  label              text NOT NULL,
  lat                double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng                double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  fix_time           timestamptz NOT NULL
);

CREATE INDEX track_points_symbol_idx
  ON track_points (frame_operation_id, map_symbol_id, fix_time);

CREATE FUNCTION track_points_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND (NOT EXISTS (SELECT 1 FROM frame_operations WHERE id = OLD.frame_operation_id)
          OR exercise_deletion(OLD.frame_operation_id)) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Fahrzeugspuren lassen sich nicht ändern oder löschen.';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE TRIGGER track_points_immutable
  BEFORE UPDATE OR DELETE ON track_points
  FOR EACH ROW EXECUTE FUNCTION track_points_immutable();

CREATE TRIGGER track_points_untruncatable
  BEFORE TRUNCATE ON track_points
  FOR EACH STATEMENT EXECUTE FUNCTION track_points_immutable();
