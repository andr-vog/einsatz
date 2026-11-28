-- Ein Kartenzeichen kann einem Traccar-Gerät folgen. Dasselbe Gerät darf in
-- mehreren Einsätzen hängen, je Einsatz aber nur an einem Kartenzeichen.
ALTER TABLE map_symbols ADD COLUMN traccar_device_id integer;

CREATE UNIQUE INDEX map_symbols_traccar_device_idx
  ON map_symbols (operation_id, traccar_device_id);
CREATE INDEX map_symbols_traccar_device_lookup_idx
  ON map_symbols (traccar_device_id) WHERE traccar_device_id IS NOT NULL;

ALTER TABLE map_symbols DROP CONSTRAINT map_symbols_position_source_check;
ALTER TABLE map_symbols ADD CONSTRAINT map_symbols_position_source_check
  CHECK (position_source IN ('manual', 'device', 'traccar'));
