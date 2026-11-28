-- Der Gerätelink entfällt; Kräfteortung läuft nur noch über Traccar.
-- Zeichen, die per Gerätelink gemeldet hatten, bleiben an der zuletzt
-- gemeldeten Position und sind wieder manuell verortet.
UPDATE map_symbols
   SET position_source = 'manual', reported_at = NULL
 WHERE position_source = 'device';

ALTER TABLE map_symbols DROP CONSTRAINT map_symbols_position_source_check;
ALTER TABLE map_symbols ADD CONSTRAINT map_symbols_position_source_check
  CHECK (position_source IN ('manual', 'traccar'));

ALTER TABLE map_symbols DROP COLUMN device_link_token;
ALTER TABLE operations DROP COLUMN device_links_enabled;
