-- Bereitstellungsraum (Spezifikation 19): Aufenthalte von Fahrzeugen in
-- einer Stelle der Art „Bereitstellungsraum“, und Fremdfahrzeuge ohne Eintrag
-- in den Stammdaten.

-- Fremdfahrzeuge haben keine Stammdaten; Funkrufname, Typ, Gliederung und
-- Besatzung stehen ohnehin als Momentaufnahme in der Zeile.
ALTER TABLE frame_operation_vehicles ALTER COLUMN vehicle_id DROP NOT NULL;
-- Ein Funkrufname ist je Rahmeneinsatz unter den eingesetzten Fahrzeugen
-- eindeutig, auch zwischen eigenen und Fremdfahrzeugen.
CREATE UNIQUE INDEX frame_operation_vehicles_call_sign_idx
  ON frame_operation_vehicles (frame_operation_id, lower(call_sign))
  WHERE released_at IS NULL;

CREATE TABLE staging_stays (
  id                         uuid PRIMARY KEY,
  frame_operation_id         uuid NOT NULL REFERENCES frame_operations (id) ON DELETE CASCADE,
  station_id                 uuid NOT NULL REFERENCES stations (id),
  frame_operation_vehicle_id uuid NOT NULL REFERENCES frame_operation_vehicles (id),
  arrived_at                 timestamptz NOT NULL,
  contact_name               text,
  contact_phone              text,
  note                       text,
  accepted_by                text NOT NULL,
  departed_at                timestamptz,
  -- Ziel des Abgangs: an Einsatz, in anderen Raum, entlassen, sonstiges.
  departure_kind             text CHECK (departure_kind IN
                               ('einsatz', 'raum', 'entlassen', 'sonstiges')),
  departure_incident_id      uuid REFERENCES incidents (id),
  departure_station_id       uuid REFERENCES stations (id),
  departure_note             text,
  departed_by                text,
  CHECK ((departed_at IS NULL) = (departure_kind IS NULL)),
  CHECK ((departed_at IS NULL) = (departed_by IS NULL)),
  CHECK (departed_at IS NULL OR departed_at >= arrived_at),
  CHECK ((departure_kind = 'einsatz') = (departure_incident_id IS NOT NULL)),
  CHECK ((departure_kind = 'raum') = (departure_station_id IS NOT NULL))
);

CREATE INDEX staging_stays_frame_operation_idx ON staging_stays (frame_operation_id);
-- Ein Fahrzeug ist höchstens in einem Raum zugleich.
CREATE UNIQUE INDEX staging_stays_open_idx
  ON staging_stays (frame_operation_vehicle_id) WHERE departed_at IS NULL;

-- Gelöscht wird ein Aufenthalt nur mit seinem Rahmeneinsatz (Kaskade).
CREATE FUNCTION staging_stays_undeletable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND NOT EXISTS (SELECT 1 FROM frame_operations WHERE id = OLD.frame_operation_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Aufenthalte im Bereitstellungsraum lassen sich nicht löschen.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER staging_stays_undeletable
  BEFORE DELETE ON staging_stays
  FOR EACH ROW EXECUTE FUNCTION staging_stays_undeletable();
CREATE TRIGGER staging_stays_untruncatable
  BEFORE TRUNCATE ON staging_stays
  FOR EACH STATEMENT EXECUTE FUNCTION staging_stays_undeletable();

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
    'fahrzeug-abgegangen'));
