-- Wer einen ETB-Eintrag annulliert hat und wann. Frühere Annullierungen
-- haben keine Angaben dazu; sie bleiben leer.
ALTER TABLE journal_entries
  ADD COLUMN annulled_at timestamptz,
  ADD COLUMN annulled_by text;
