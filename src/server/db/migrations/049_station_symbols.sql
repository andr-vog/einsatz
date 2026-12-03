-- Spezifikation 19: Eine Stelle kann mit einem Kartenzeichen ihres
-- Rahmeneinsatzes verknüpft sein; am Kartenzeichen eines
-- Bereitstellungsraums steht die Zahl der Fahrzeuge im Raum. Ein
-- Kartenzeichen gehört höchstens zu einer Stelle; wird es gelöscht, löst
-- sich die Verknüpfung.
ALTER TABLE stations
  ADD COLUMN map_symbol_id uuid REFERENCES map_symbols (id) ON DELETE SET NULL;
CREATE UNIQUE INDEX stations_map_symbol_idx ON stations (map_symbol_id)
  WHERE map_symbol_id IS NOT NULL;

-- Das Kartenzeichen liegt auf der Lagekarte desselben Rahmeneinsatzes.
CREATE FUNCTION stations_map_symbol_same_frame() RETURNS trigger AS $$
BEGIN
  IF NEW.map_symbol_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM map_symbols
        WHERE id = NEW.map_symbol_id
          AND frame_operation_id = NEW.frame_operation_id) THEN
    RAISE EXCEPTION 'Das Kartenzeichen gehört zu einem anderen Rahmeneinsatz.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER stations_map_symbol_same_frame
  BEFORE INSERT OR UPDATE OF map_symbol_id ON stations
  FOR EACH ROW EXECUTE FUNCTION stations_map_symbol_same_frame();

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
    'stelle-verknüpfung-gelöst'));
