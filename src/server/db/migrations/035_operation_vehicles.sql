-- Fahrzeug- und Kräfteübersicht (Backlog 06): Fahrzeuge der Stammdaten,
-- die in einen Einsatz eingesetzt sind. Bis Backlog 13 ist der heutige
-- Einsatz der Rahmeneinsatz, dies also sein Fahrzeugpool; die Zuweisung an
-- einen Einsatz darunter kommt dann als eigene Spalte hinzu.
--
-- Funkrufname, Typ, Gliederung und Zeichen sind beim Einsetzen übernommen
-- (Momentaufnahme): Spätere Änderungen der Stammdaten wirken nur auf künftige
-- Einsätze. Herauslösen beendet einen Eintrag, gelöscht wird er nie.
CREATE TABLE operation_vehicles (
  id                       uuid PRIMARY KEY,
  operation_id             uuid NOT NULL REFERENCES operations (id) ON DELETE CASCADE,
  vehicle_id               uuid NOT NULL REFERENCES vehicles (id),
  call_sign                text NOT NULL,
  vehicle_type             text NOT NULL,
  organizational_unit_name text,
  composition              jsonb,
  leaders                  integer NOT NULL CHECK (leaders BETWEEN 0 AND 99),
  sub_leaders              integer NOT NULL CHECK (sub_leaders BETWEEN 0 AND 99),
  crew                     integer NOT NULL CHECK (crew BETWEEN 0 AND 99),
  -- FMS-Zustand; 5 und 0 sind kein Zustand, sondern ein Sprechwunsch.
  status                   smallint NOT NULL DEFAULT 2
                             CHECK (status IN (1, 2, 3, 4, 6, 7, 8)),
  status_changed_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  speech_request           smallint CHECK (speech_request IN (0, 5)),
  speech_requested_at      timestamptz,
  map_symbol_id            uuid REFERENCES map_symbols (id) ON DELETE SET NULL,
  deployed_at              timestamptz NOT NULL DEFAULT clock_timestamp(),
  released_at              timestamptz,
  CHECK ((speech_request IS NULL) = (speech_requested_at IS NULL))
);

CREATE INDEX operation_vehicles_operation_idx ON operation_vehicles (operation_id);
-- Je Einsatz ist ein Fahrzeug höchstens einmal eingesetzt …
CREATE UNIQUE INDEX operation_vehicles_deployed_idx
  ON operation_vehicles (operation_id, vehicle_id) WHERE released_at IS NULL;
-- … und ein Kartenzeichen mit höchstens einem eingesetzten Fahrzeug verknüpft.
CREATE UNIQUE INDEX operation_vehicles_map_symbol_idx
  ON operation_vehicles (map_symbol_id)
  WHERE map_symbol_id IS NOT NULL AND released_at IS NULL;

-- Gelöscht wird ein eingesetztes Fahrzeug nur mit seinem Einsatz (Kaskade).
CREATE FUNCTION operation_vehicles_undeletable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND NOT EXISTS (SELECT 1 FROM operations WHERE id = OLD.operation_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Eingesetzte Fahrzeuge lassen sich nicht löschen, nur herauslösen.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER operation_vehicles_undeletable
  BEFORE DELETE ON operation_vehicles
  FOR EACH ROW EXECUTE FUNCTION operation_vehicles_undeletable();
CREATE TRIGGER operation_vehicles_untruncatable
  BEFORE TRUNCATE ON operation_vehicles
  FOR EACH STATEMENT EXECUTE FUNCTION operation_vehicles_undeletable();

ALTER TABLE operation_log DROP CONSTRAINT operation_log_kind_check;
ALTER TABLE operation_log ADD CONSTRAINT operation_log_kind_check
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
    'fahrzeug-verknüpfung-gelöst'));
