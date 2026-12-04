-- Security-Audit 2 N4: Die Laufzeitrolle darf per DML fast alles. Diese
-- Trigger halten, was die App ohnehin nie tut, auch neben ihr fest: Wer die
-- App übernimmt oder eine SQL-Injection fände, kann das ETB nicht fälschen,
-- keinen abgeschlossenen Rahmeneinsatz wieder öffnen und keinen widerrufenen
-- Ansichtslink wieder gültig machen.

-- ETB: Einträge und frühere Fassungen werden nie gelöscht, außer mit ihrem
-- Rahmeneinsatz (Kaskade; Rahmeneinsätze sind ihrerseits unlöschbar).
CREATE FUNCTION journal_undeletable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND NOT EXISTS (SELECT 1 FROM frame_operations WHERE id = OLD.frame_operation_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Das ETB lässt sich nicht löschen oder umschreiben, nur korrigieren oder annullieren.';
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION journal_revisions_undeletable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND NOT EXISTS (SELECT 1 FROM journal_entries WHERE id = OLD.entry_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Das ETB lässt sich nicht löschen oder umschreiben, nur korrigieren oder annullieren.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER journal_entries_undeletable
  BEFORE DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION journal_undeletable();
CREATE TRIGGER journal_entries_no_truncate
  BEFORE TRUNCATE ON journal_entries
  FOR EACH STATEMENT EXECUTE FUNCTION journal_undeletable();
CREATE TRIGGER journal_entry_revisions_undeletable
  BEFORE DELETE OR UPDATE ON journal_entry_revisions
  FOR EACH ROW EXECUTE FUNCTION journal_revisions_undeletable();
CREATE TRIGGER journal_entry_revisions_no_truncate
  BEFORE TRUNCATE ON journal_entry_revisions
  FOR EACH STATEMENT EXECUTE FUNCTION journal_revisions_undeletable();

-- Eine Korrektur ändert Text, Urheber und Meldeweg; Nummer, Zeit, Art,
-- Rahmeneinsatz und Einsatz bleiben. Ein annullierter Eintrag bleibt, wie er
-- ist.
CREATE FUNCTION journal_entry_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.frame_operation_id IS DISTINCT FROM OLD.frame_operation_id
     OR NEW.number IS DISTINCT FROM OLD.number
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.incident_id IS DISTINCT FROM OLD.incident_id
     OR (OLD.state = 'annulliert' AND NEW IS DISTINCT FROM OLD) THEN
    RAISE EXCEPTION 'Das ETB lässt sich nicht löschen oder umschreiben, nur korrigieren oder annullieren.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER journal_entries_fixed
  BEFORE UPDATE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION journal_entry_fixed();

-- Abgeschlossen bleibt abgeschlossen.
CREATE FUNCTION frame_operation_stays_closed() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'closed' AND NEW.status IS DISTINCT FROM 'closed' THEN
    RAISE EXCEPTION 'Der Rahmeneinsatz ist abgeschlossen.' USING ERRCODE = 'EIN01';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER frame_operations_stay_closed
  BEFORE UPDATE OF status ON frame_operations
  FOR EACH ROW EXECUTE FUNCTION frame_operation_stays_closed();

-- Ein Widerruf ist endgültig: Danach ändert sich am Ansichtslink nichts mehr.
CREATE FUNCTION view_link_revocation_final() RETURNS trigger AS $$
BEGIN
  IF OLD.revoked_at IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'Der Ansichtslink ist widerrufen; das lässt sich nicht ändern.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER view_links_revocation_final
  BEFORE UPDATE ON view_links
  FOR EACH ROW EXECUTE FUNCTION view_link_revocation_final();
