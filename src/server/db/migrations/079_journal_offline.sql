-- Offline-Modus (ELW ohne Netz, 06.12.2026): Ein Gerät ohne Verbindung
-- puffert neue ETB-Einträge und schickt sie beim Wiederverbinden nach.
--
-- - `client_id`: die Kennung, die das Gerät dem Eintrag beim Schreiben gibt.
--   Kommt derselbe Eintrag zweimal an (die Antwort auf den ersten Versand ging
--   verloren), steht er trotzdem nur einmal im ETB.
-- - `recorded_at`: wann der Eintrag offline auf dem Gerät erfasst wurde (Uhr
--   des Geräts, nur plausible Werte). Nummer und `created_at` vergibt weiter
--   der Server beim Eingang; die Reihenfolge im ETB bleibt so die des
--   Eingangs, und die Gerätezeit steht nur daneben.
--
-- Beide gehören zum Eintrag, nicht zur Fassung: Eine Korrektur ändert sie
-- nicht.

ALTER TABLE journal_entries
  ADD COLUMN client_id uuid UNIQUE,
  ADD COLUMN recorded_at timestamptz;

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
     OR (OLD.state = 'annulliert' AND NEW IS DISTINCT FROM OLD) THEN
    RAISE EXCEPTION 'Das ETB lässt sich nicht löschen oder umschreiben, nur korrigieren oder annullieren.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
