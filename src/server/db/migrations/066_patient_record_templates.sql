-- Patientenprotokoll (Spezifikation 20), Etappe 2: Protokollvorlagen und die
-- gemeinsamen Einstellungen dazu. Vorlagen sind Konfiguration ohne
-- Personenbezug und liegen deshalb in `public`, gepflegt vom Admin; die
-- Protokolle im Schema `patient` verweisen später auf eine Fassung.

-- Je Protokollart eine Vorlage mit dem Entwurf, an dem der Admin arbeitet.
-- Die mitgelieferten Vorlagen legt die Anwendung beim ersten Zugriff an.
CREATE TABLE patient_record_templates (
  id               uuid PRIMARY KEY,
  kind             text NOT NULL UNIQUE CHECK (kind IN (
                     'einfaches-ereignis',
                     'kleines-protokoll',
                     'verzichtserklaerung',
                     'patientenprotokoll')),
  draft            jsonb NOT NULL,
  draft_updated_at timestamptz NOT NULL DEFAULT now(),
  draft_updated_by text NOT NULL
);

-- Veröffentlichte Fassungen: unveränderbar, damit ein Protokoll auch nach
-- 10 Jahren mit der Fassung gelesen wird, mit der es angelegt wurde.
-- `snapshot` hält Erklärungstexte, Organisation und Statistikwerte fest.
CREATE TABLE patient_record_template_versions (
  id           uuid PRIMARY KEY,
  template_id  uuid NOT NULL REFERENCES patient_record_templates (id),
  version      integer NOT NULL CHECK (version > 0),
  content      jsonb NOT NULL,
  snapshot     jsonb NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  published_by text NOT NULL,
  UNIQUE (template_id, version)
);

-- Erklärungstexte mit Fassung; eine Änderung ist eine neue Fassung.
CREATE TABLE patient_record_texts (
  kind       text NOT NULL CHECK (kind IN (
               'verweigerung', 'einwilligung', 'aufklaerung')),
  version    integer NOT NULL CHECK (version > 0),
  body       text NOT NULL CHECK (btrim(body) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL,
  PRIMARY KEY (kind, version)
);

CREATE FUNCTION patient_record_versions_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Eine veröffentlichte Fassung ist nicht änderbar.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER patient_record_template_versions_immutable
  BEFORE UPDATE OR DELETE ON patient_record_template_versions
  FOR EACH ROW EXECUTE FUNCTION patient_record_versions_immutable();
CREATE TRIGGER patient_record_template_versions_untruncatable
  BEFORE TRUNCATE ON patient_record_template_versions
  FOR EACH STATEMENT EXECUTE FUNCTION patient_record_versions_immutable();
CREATE TRIGGER patient_record_texts_immutable
  BEFORE UPDATE OR DELETE ON patient_record_texts
  FOR EACH ROW EXECUTE FUNCTION patient_record_versions_immutable();
CREATE TRIGGER patient_record_texts_untruncatable
  BEFORE TRUNCATE ON patient_record_texts
  FOR EACH STATEMENT EXECUTE FUNCTION patient_record_versions_immutable();

-- Vorlagen werden nicht gelöscht: Fassungen verweisen auf sie.
CREATE FUNCTION patient_record_templates_undeletable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Eine Protokollvorlage lässt sich nicht löschen.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER patient_record_templates_undeletable
  BEFORE DELETE ON patient_record_templates
  FOR EACH ROW EXECUTE FUNCTION patient_record_templates_undeletable();
CREATE TRIGGER patient_record_templates_untruncatable
  BEFORE TRUNCATE ON patient_record_templates
  FOR EACH STATEMENT EXECUTE FUNCTION patient_record_templates_undeletable();

-- Organisation in den Erklärungstexten (Andreas, 05.12.2026) und die
-- Statistikwerte, anwendungsweit gepflegt.
ALTER TABLE app_settings
  ADD COLUMN patient_organization text NOT NULL
    DEFAULT 'DRK-Kreisverband Ludwigsburg e.V. und seine angeschlossenen Einsatzeinheiten und Ortsvereine'
    CHECK (btrim(patient_organization) <> ''),
  ADD COLUMN patient_statistics jsonb NOT NULL DEFAULT '{
    "einsatzart": ["Beratung", "Betreuung", "Chirurgischer Notfall",
                   "Internistischer Notfall", "Pädiatrischer Notfall"],
    "einsatzkriterien": ["Alkohol / Drogen", "Kein Patient aufgefunden",
                         "Nachalarmierung RD / Notarzt",
                         "Patient unter 18 Jahre"]
  }'::jsonb;
