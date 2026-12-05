-- Patientenprotokoll (Spezifikation 20, „Später“: Konfiguration je
-- Rahmeneinsatz, Andreas 05.12.2026): Je Rahmeneinsatz lassen sich einzelne
-- Protokollarten abschalten und eigene Felder ergänzen, z. B. „Läufernummer“
-- bei einem Lauf. Ohne Zeile bietet ein Rahmeneinsatz alle Protokollarten
-- ohne Ergänzungen an. Konfiguration ohne Personenbezug, deshalb in `public`.
CREATE TABLE frame_operation_patient_settings (
  frame_operation_id uuid PRIMARY KEY REFERENCES frame_operations (id) ON DELETE CASCADE,
  -- Die abgeschalteten Protokollarten; mindestens eine bleibt angeboten.
  disabled_kinds     text[] NOT NULL DEFAULT '{}' CHECK (
                       disabled_kinds <@ ARRAY[
                         'einfaches-ereignis',
                         'kleines-protokoll',
                         'verzichtserklaerung',
                         'patientenprotokoll']::text[]
                       AND cardinality(disabled_kinds) < 4),
  -- Eigene Felder wie in einer Vorlage, je mit den Protokollarten, in denen
  -- sie erscheinen. Geprüft von der Anwendung.
  extra_fields       jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(extra_fields) = 'array'),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  updated_by         text NOT NULL
);

-- Ein Protokoll hält die Ergänzungen fest, mit denen es angelegt wurde: Eine
-- spätere Änderung der Konfiguration ändert es nicht.
ALTER TABLE patient.records
  ADD COLUMN extra_fields jsonb NOT NULL DEFAULT '[]'
    CHECK (jsonb_typeof(extra_fields) = 'array');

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
     OR NEW.extra_fields IS DISTINCT FROM OLD.extra_fields
     OR NEW.late_entry IS DISTINCT FROM OLD.late_entry THEN
    RAISE EXCEPTION 'Nummer, Rahmeneinsatz und Urheber eines Patientenprotokolls lassen sich nicht ändern.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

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
    'patientenprotokoll-abgeschlossen',
    'patientenprotokolle-abgelegt',
    'patientenablage-fehlgeschlagen',
    'patientenprotokolle-gelöscht',
    'patientenprotokoll-konfiguriert'));
