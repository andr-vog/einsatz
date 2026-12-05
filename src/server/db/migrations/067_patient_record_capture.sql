-- Patientenprotokoll (Spezifikation 20), Etappe 3: Erfassung am Gerät.

-- UHS- und Helfergeräte (Entscheidung 3, Voraussetzung 5) nach dem Muster des
-- Raumkontos: Ein Einmal-Code aus einem QR-Code meldet genau ein Gerät an,
-- ohne Nutzerzeile und ohne Rolle. Ohne Daten von Patienten, deshalb in
-- `public`. Gespeichert sind nur Hashes.
CREATE TABLE patient_devices (
  id                 uuid PRIMARY KEY,
  frame_operation_id uuid NOT NULL REFERENCES frame_operations (id) ON DELETE CASCADE,
  kind               text NOT NULL CHECK (kind IN ('uhs', 'helfer')),
  -- Die UHS eines UHS-Geräts; bei einem Helfergerät die UHS, die den Code
  -- ausgab, ohne sie die Führung.
  station_id         uuid REFERENCES stations (id),
  code_hash          text NOT NULL UNIQUE,
  code_expires_at    timestamptz NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  created_by         text NOT NULL,
  -- Nach dem Einlösen: laufende Nummer („UHS-Gerät 2“ je UHS, „Helfer 3“ je
  -- Rahmeneinsatz) und Sitzung.
  number             integer,
  session_hash       text UNIQUE,
  signed_in_at       timestamptz,
  last_used_at       timestamptz,
  -- Helfergerät: der Name, den der Helfer bei der Anmeldung angibt.
  holder_name        text CHECK (btrim(holder_name) <> ''),
  -- UHS-Gerät: Bildschirmsperre mit PIN (Hash), Fehlversuche, entsperrt bis
  -- und wer das Gerät gerade bedient (Name je Eintrag).
  pin_hash           text,
  pin_failures       integer NOT NULL DEFAULT 0,
  unlocked_until     timestamptz,
  operator           text CHECK (btrim(operator) <> ''),
  -- Ungültig: ersetzt, abgemeldet oder zu oft falsche PIN.
  revoked_at         timestamptz,
  revoked_by         text,
  CHECK ((session_hash IS NULL) = (signed_in_at IS NULL)),
  CHECK ((session_hash IS NULL) = (number IS NULL)),
  CHECK ((revoked_at IS NULL) = (revoked_by IS NULL)),
  CHECK (kind = 'helfer' OR station_id IS NOT NULL),
  CHECK (kind = 'uhs' OR (pin_hash IS NULL AND operator IS NULL)),
  CHECK (kind = 'helfer' OR holder_name IS NULL),
  CHECK (kind = 'uhs' OR session_hash IS NULL OR holder_name IS NOT NULL),
  CHECK (kind = 'helfer' OR session_hash IS NULL OR pin_hash IS NOT NULL)
);

CREATE INDEX patient_devices_frame_operation_idx ON patient_devices (frame_operation_id);
CREATE UNIQUE INDEX patient_devices_uhs_number_idx
  ON patient_devices (station_id, number) WHERE kind = 'uhs';
CREATE UNIQUE INDEX patient_devices_helper_number_idx
  ON patient_devices (frame_operation_id, number) WHERE kind = 'helfer';

-- Gelöscht wird ein Gerät nur mit seinem Rahmeneinsatz (Kaskade).
CREATE FUNCTION patient_devices_undeletable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND NOT EXISTS (SELECT 1 FROM frame_operations WHERE id = OLD.frame_operation_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'UHS- und Helfergeräte lassen sich nicht löschen.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER patient_devices_undeletable
  BEFORE DELETE ON patient_devices
  FOR EACH ROW EXECUTE FUNCTION patient_devices_undeletable();
CREATE TRIGGER patient_devices_untruncatable
  BEFORE TRUNCATE ON patient_devices
  FOR EACH STATEMENT EXECUTE FUNCTION patient_devices_undeletable();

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
    'raumgeräte-abgemeldet',
    'ansichtslink-erzeugt',
    'ansichtslink-widerrufen',
    'uhs-code-erzeugt',
    'helfercode-erzeugt',
    'patientengerät-angemeldet',
    'patientengerät-abgemeldet',
    'patientenprotokoll-angelegt',
    'patientenprotokoll-übergeben',
    'patientenprotokoll-abgeschlossen'));

-- Das Protokoll selbst: Protokollart und die Fassung der Vorlage, mit der es
-- angelegt wurde (bleibt für immer), optional der verknüpfte Einsatz, ob es
-- von Papier nacherfasst wurde, und der Abschluss.
ALTER TABLE patient.records
  ADD COLUMN kind text NOT NULL CHECK (kind IN (
    'einfaches-ereignis',
    'kleines-protokoll',
    'verzichtserklaerung',
    'patientenprotokoll')),
  ADD COLUMN template_version_id uuid NOT NULL
    REFERENCES public.patient_record_template_versions (id),
  ADD COLUMN incident_id uuid REFERENCES public.incidents (id),
  ADD COLUMN late_entry boolean NOT NULL DEFAULT false,
  ADD COLUMN status text NOT NULL DEFAULT 'offen'
    CHECK (status IN ('offen', 'abgeschlossen')),
  ADD COLUMN closure text CHECK (closure IN (
    'rettungsdienst', 'entlassung', 'verzicht', 'ohne-patientenkontakt')),
  ADD COLUMN closed_at timestamptz,
  ADD COLUMN closed_by text,
  ADD CONSTRAINT records_closed_consistent CHECK (
    (status = 'abgeschlossen') = (closure IS NOT NULL)
    AND (closure IS NULL) = (closed_at IS NULL)
    AND (closed_at IS NULL) = (closed_by IS NULL));

-- Nummer, Rahmeneinsatz, Urheber, Protokollart, Vorlagenfassung und
-- „nacherfasst“ bleiben; ein abgeschlossenes Protokoll ändert sich gar nicht
-- mehr (Entscheidung 13), Korrekturen sind Nachträge.
CREATE OR REPLACE FUNCTION patient.record_fixed() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'abgeschlossen' THEN
    RAISE EXCEPTION 'Ein abgeschlossenes Patientenprotokoll ist unveränderbar.'
      USING ERRCODE = 'EIN02';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.frame_operation_id IS DISTINCT FROM OLD.frame_operation_id
     OR NEW.number IS DISTINCT FROM OLD.number
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.template_version_id IS DISTINCT FROM OLD.template_version_id
     OR NEW.late_entry IS DISTINCT FROM OLD.late_entry THEN
    RAISE EXCEPTION 'Nummer, Rahmeneinsatz und Urheber eines Patientenprotokolls lassen sich nicht ändern.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Die Werte: jede Änderung eine neue Zeile mit Urheber, Gerät und Zeit, der
-- Wert verschlüsselt mit dem Schlüssel des Rahmeneinsatzes. Nichts wird still
-- überschrieben; der aktuelle Wert eines Felds ist seine jüngste Zeile.
CREATE TABLE patient.record_values (
  id         uuid PRIMARY KEY,
  record_id  uuid NOT NULL REFERENCES patient.records (id),
  -- Katalogschlüssel, Kennung eines eigenen Felds oder eines Bausteins.
  key        text NOT NULL CHECK (key ~ '^[a-z0-9][a-z0-9.-]{0,79}$'),
  value      text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_by text NOT NULL CHECK (btrim(changed_by) <> ''),
  device     text NOT NULL CHECK (btrim(device) <> '')
);

CREATE INDEX record_values_record_idx ON patient.record_values (record_id, changed_at);

-- Wer das Protokoll gerade führt und wer es vorher geführt hat
-- (Versorgungskette): eine UHS oder ein Helfergerät. `holder` ist die
-- Momentaufnahme des Namens.
CREATE TABLE patient.record_holders (
  id         uuid PRIMARY KEY,
  record_id  uuid NOT NULL REFERENCES patient.records (id),
  station_id uuid REFERENCES public.stations (id),
  device_id  uuid REFERENCES public.patient_devices (id),
  holder     text NOT NULL CHECK (btrim(holder) <> ''),
  since      timestamptz NOT NULL DEFAULT clock_timestamp(),
  until      timestamptz,
  CHECK ((station_id IS NULL) <> (device_id IS NULL)),
  CHECK (until IS NULL OR until >= since)
);

CREATE UNIQUE INDEX record_holders_current_idx
  ON patient.record_holders (record_id) WHERE until IS NULL;
CREATE INDEX record_holders_station_idx ON patient.record_holders (station_id);
CREATE INDEX record_holders_device_idx ON patient.record_holders (device_id);

-- Nachträge an einem abgeschlossenen Protokoll, verschlüsselt.
CREATE TABLE patient.record_addenda (
  id         uuid PRIMARY KEY,
  record_id  uuid NOT NULL REFERENCES patient.records (id),
  text       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL CHECK (btrim(created_by) <> ''),
  device     text NOT NULL CHECK (btrim(device) <> '')
);

CREATE INDEX record_addenda_record_idx ON patient.record_addenda (record_id, created_at);

-- Werte, Übergaben und Nachträge nur in einem nicht abgeschlossenen
-- Rahmeneinsatz (Voraussetzung 8); Werte und Übergaben nur an einem offenen
-- Protokoll, Nachträge nur an einem abgeschlossenen. FOR SHARE wartet auf ein
-- gleichzeitiges Abschließen von Protokoll oder Rahmeneinsatz und liest
-- danach dessen Ergebnis. SECURITY DEFINER wie beim Protokoll selbst.
CREATE FUNCTION patient.refuse_closed_record() RETURNS trigger
  SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  record_status text;
  frame_status text;
BEGIN
  SELECT r.status, f.status INTO record_status, frame_status
    FROM patient.records r
    JOIN public.frame_operations f ON f.id = r.frame_operation_id
   WHERE r.id = NEW.record_id
     FOR SHARE OF r, f;
  IF frame_status = 'closed' THEN
    RAISE EXCEPTION 'Der Rahmeneinsatz ist abgeschlossen.' USING ERRCODE = 'EIN01';
  END IF;
  IF TG_TABLE_NAME = 'record_addenda' THEN
    IF record_status <> 'abgeschlossen' THEN
      RAISE EXCEPTION 'Ein Nachtrag gehört an ein abgeschlossenes Patientenprotokoll.';
    END IF;
  ELSIF record_status = 'abgeschlossen' THEN
    RAISE EXCEPTION 'Ein abgeschlossenes Patientenprotokoll ist unveränderbar.'
      USING ERRCODE = 'EIN02';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER record_values_closed_guard
  BEFORE INSERT ON patient.record_values
  FOR EACH ROW EXECUTE FUNCTION patient.refuse_closed_record();
CREATE TRIGGER record_holders_closed_guard
  BEFORE INSERT ON patient.record_holders
  FOR EACH ROW EXECUTE FUNCTION patient.refuse_closed_record();
CREATE TRIGGER record_addenda_closed_guard
  BEFORE INSERT ON patient.record_addenda
  FOR EACH ROW EXECUTE FUNCTION patient.refuse_closed_record();

-- Werte und Nachträge sind nur anzuhängen, nie zu ändern oder zu löschen.
CREATE FUNCTION patient.append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Werte und Nachträge eines Patientenprotokolls sind nicht änderbar.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER record_values_append_only
  BEFORE UPDATE OR DELETE ON patient.record_values
  FOR EACH ROW EXECUTE FUNCTION patient.append_only();
CREATE TRIGGER record_values_untruncatable
  BEFORE TRUNCATE ON patient.record_values
  FOR EACH STATEMENT EXECUTE FUNCTION patient.append_only();
CREATE TRIGGER record_addenda_append_only
  BEFORE UPDATE OR DELETE ON patient.record_addenda
  FOR EACH ROW EXECUTE FUNCTION patient.append_only();
CREATE TRIGGER record_addenda_untruncatable
  BEFORE TRUNCATE ON patient.record_addenda
  FOR EACH STATEMENT EXECUTE FUNCTION patient.append_only();

-- Eine Übergabe beendet die bisherige Führung genau einmal; sonst bleibt alles.
CREATE FUNCTION patient.record_holder_fixed() RETURNS trigger AS $$
BEGIN
  IF OLD.until IS NOT NULL
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.record_id IS DISTINCT FROM OLD.record_id
     OR NEW.station_id IS DISTINCT FROM OLD.station_id
     OR NEW.device_id IS DISTINCT FROM OLD.device_id
     OR NEW.holder IS DISTINCT FROM OLD.holder
     OR NEW.since IS DISTINCT FROM OLD.since THEN
    RAISE EXCEPTION 'Die Versorgungskette eines Patientenprotokolls ist nicht änderbar.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER record_holders_fixed
  BEFORE UPDATE ON patient.record_holders
  FOR EACH ROW EXECUTE FUNCTION patient.record_holder_fixed();
CREATE TRIGGER record_holders_undeletable
  BEFORE DELETE ON patient.record_holders
  FOR EACH ROW EXECUTE FUNCTION patient.append_only();
CREATE TRIGGER record_holders_untruncatable
  BEFORE TRUNCATE ON patient.record_holders
  FOR EACH STATEMENT EXECUTE FUNCTION patient.append_only();
