-- Ob ein Kartenzeichen, das einem Traccar-Gerät folgt, gerade als veraltet
-- im technischen Einsatzprotokoll steht. So landet jeder Wechsel zwischen
-- veraltet und wieder live genau einmal dort, nicht jede Positionsmeldung.
ALTER TABLE map_symbols ADD COLUMN tracker_stale boolean NOT NULL DEFAULT false;

ALTER TABLE operation_log DROP CONSTRAINT operation_log_kind_check;
ALTER TABLE operation_log ADD CONSTRAINT operation_log_kind_check
  CHECK (kind IN (
    'gerätelinks-eingeschaltet',
    'gerätelinks-ausgeschaltet',
    'traccar-zugeordnet',
    'traccar-gelöst',
    'traccar-veraltet',
    'traccar-live'));
