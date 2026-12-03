-- Ein abgeschlossener Rahmeneinsatz ist Dokumentation: Kartenzeichen,
-- Bereiche, KML-Ebenen und Bild-Overlays ändern sich danach nicht mehr.
-- Die App prüft das vorab; der Trigger macht es atomar. FOR SHARE wartet auf
-- ein gleichzeitiges Abschließen und sieht danach den neuen Status.
CREATE FUNCTION refuse_closed_frame_operation() RETURNS trigger AS $$
DECLARE
  frame_operation uuid := CASE WHEN TG_OP = 'DELETE'
    THEN OLD.frame_operation_id ELSE NEW.frame_operation_id END;
BEGIN
  PERFORM 1 FROM frame_operations
    WHERE id = frame_operation AND status <> 'closed' FOR SHARE;
  IF NOT FOUND AND EXISTS (SELECT 1 FROM frame_operations WHERE id = frame_operation) THEN
    RAISE EXCEPTION 'Der Rahmeneinsatz ist abgeschlossen.' USING ERRCODE = 'EIN01';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER map_symbols_closed_guard
  BEFORE INSERT OR UPDATE OR DELETE ON map_symbols
  FOR EACH ROW EXECUTE FUNCTION refuse_closed_frame_operation();
CREATE TRIGGER areas_closed_guard
  BEFORE INSERT OR UPDATE OR DELETE ON areas
  FOR EACH ROW EXECUTE FUNCTION refuse_closed_frame_operation();
CREATE TRIGGER kml_overlays_closed_guard
  BEFORE INSERT OR UPDATE OR DELETE ON kml_overlays
  FOR EACH ROW EXECUTE FUNCTION refuse_closed_frame_operation();
CREATE TRIGGER image_overlays_closed_guard
  BEFORE INSERT OR UPDATE OR DELETE ON image_overlays
  FOR EACH ROW EXECUTE FUNCTION refuse_closed_frame_operation();
