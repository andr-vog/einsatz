-- Anmeldeeinträge im Systemprotokoll werden nach 90 Tagen gelöscht
-- (Backlog 02). Die Frist steht nur hier: Der Trigger und der tägliche
-- Aufräumlauf der Anwendung lesen sie aus dieser Funktion.
CREATE FUNCTION system_log_login_retention() RETURNS interval
  LANGUAGE sql IMMUTABLE AS $$ SELECT interval '90 days' $$;

-- Löschen geht nur für Anmeldeeinträge, die älter sind als die Frist; alle
-- anderen Einträge bleiben unlöschbar, Ändern und Leeren bleiben gesperrt.
CREATE OR REPLACE FUNCTION system_log_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND OLD.kind LIKE 'anmeldung-%'
     AND OLD.occurred_at < now() - system_log_login_retention() THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Das Systemprotokoll ist nicht änderbar.';
END;
$$ LANGUAGE plpgsql;
