-- Raumkonto (Spezifikation 19): Ein Smartphone meldet sich per Einmal-Code
-- aus einem QR-Code für genau einen Bereitstellungsraum an. Je Code eine
-- Zeile; nach dem Einlösen trägt sie die Sitzung des Geräts. Gespeichert sind
-- nur Hashes. Kein Eintrag in users, keine Rolle.
CREATE TABLE room_devices (
  id                 uuid PRIMARY KEY,
  frame_operation_id uuid NOT NULL REFERENCES frame_operations (id) ON DELETE CASCADE,
  station_id         uuid NOT NULL REFERENCES stations (id),
  code_hash          text NOT NULL UNIQUE,
  code_expires_at    timestamptz NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  created_by         text NOT NULL,
  -- Nach dem Einlösen: laufende Nummer je Raum („Raumgerät 2“) und Sitzung.
  number             integer,
  session_hash       text UNIQUE,
  signed_in_at       timestamptz,
  last_used_at       timestamptz,
  -- Ungültig: ersetzt durch einen neuen Code oder abgemeldet.
  revoked_at         timestamptz,
  revoked_by         text,
  CHECK ((session_hash IS NULL) = (signed_in_at IS NULL)),
  CHECK ((session_hash IS NULL) = (number IS NULL)),
  CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);

CREATE INDEX room_devices_station_idx ON room_devices (station_id);
CREATE UNIQUE INDEX room_devices_number_idx ON room_devices (station_id, number);

-- Gelöscht wird ein Raumgerät nur mit seinem Rahmeneinsatz (Kaskade).
CREATE FUNCTION room_devices_undeletable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND NOT EXISTS (SELECT 1 FROM frame_operations WHERE id = OLD.frame_operation_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Raumgeräte lassen sich nicht löschen.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER room_devices_undeletable
  BEFORE DELETE ON room_devices
  FOR EACH ROW EXECUTE FUNCTION room_devices_undeletable();

CREATE TRIGGER room_devices_no_truncate
  BEFORE TRUNCATE ON room_devices
  FOR EACH STATEMENT EXECUTE FUNCTION room_devices_undeletable();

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
    'stelle-verknüpfung-gelöst',
    'raumcode-erzeugt',
    'raumgerät-angemeldet',
    'raumgeräte-abgemeldet'));
