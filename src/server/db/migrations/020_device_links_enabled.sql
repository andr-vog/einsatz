-- Gerätelinks sind je Einsatz abschaltbar und für neue Einsätze aus. Wo es
-- schon Gerätelinks gibt, bleiben sie eingeschaltet, damit keine laufende
-- Kräfteortung abreißt.
ALTER TABLE operations
  ADD COLUMN device_links_enabled boolean NOT NULL DEFAULT false;

UPDATE operations AS o
   SET device_links_enabled = true
 WHERE EXISTS (
   SELECT 1 FROM map_symbols AS ms
    WHERE ms.operation_id = o.id AND ms.device_link_token IS NOT NULL);
