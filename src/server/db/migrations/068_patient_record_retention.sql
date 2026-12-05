-- Patientenprotokoll (Spezifikation 20), Etappe 4: Ablage als PDF/A,
-- Aufbewahrung 10 Jahre und Löschen danach.

-- Je Protokoll ein PDF/A mit Unterschriften, erzeugt bei Ende des
-- Rahmeneinsatzes (Entscheidung 19), zur Ablage außerhalb der Anwendung.
-- Verschlüsselt mit dem Schlüssel des Rahmeneinsatzes wie die übrigen
-- Inhalte; `sha256` und `size` beziehen sich auf das unverschlüsselte PDF.
CREATE TABLE patient.record_archives (
  record_id  uuid PRIMARY KEY REFERENCES patient.records (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL CHECK (btrim(created_by) <> ''),
  sha256     text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  size       integer NOT NULL CHECK (size > 0),
  pdf        text NOT NULL
);

-- Das PDF/A entsteht erst, wenn der Rahmeneinsatz abgeschlossen ist und
-- sich kein Protokoll mehr ändern kann.
CREATE FUNCTION patient.refuse_archive_while_running() RETURNS trigger
  SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM 1 FROM patient.records r
    JOIN public.frame_operations f ON f.id = r.frame_operation_id
   WHERE r.id = NEW.record_id AND f.status = 'closed';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Das PDF/A eines Patientenprotokolls entsteht erst nach dem Ende des Rahmeneinsatzes.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER record_archives_after_close
  BEFORE INSERT ON patient.record_archives
  FOR EACH ROW EXECUTE FUNCTION patient.refuse_archive_while_running();

-- Ob die Aufbewahrung eines Protokolls abgelaufen ist: 10 Jahre nach dem
-- Ende seines Rahmeneinsatzes (Entscheidung 1, Voraussetzung 7).
CREATE FUNCTION patient.retention_expired(record uuid) RETURNS boolean
  STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (
    SELECT 1 FROM patient.records r
      JOIN public.frame_operations f ON f.id = r.frame_operation_id
     WHERE r.id = record AND f.status = 'closed'
       AND f.closed_at < now() - interval '10 years');
$$ LANGUAGE sql;

-- Werte, Versorgungskette, Nachträge und PDF/A bleiben unverändert; löschen
-- lässt sie nur das Ende der Aufbewahrung. Leeren nie.
CREATE OR REPLACE FUNCTION patient.append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND patient.retention_expired(OLD.record_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Werte und Nachträge eines Patientenprotokolls sind nicht änderbar.';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION patient.read_log_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND patient.retention_expired(OLD.record_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Das Lesezugriffs-Protokoll ist nicht änderbar.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER record_archives_append_only
  BEFORE UPDATE OR DELETE ON patient.record_archives
  FOR EACH ROW EXECUTE FUNCTION patient.append_only();
CREATE TRIGGER record_archives_untruncatable
  BEFORE TRUNCATE ON patient.record_archives
  FOR EACH STATEMENT EXECUTE FUNCTION patient.append_only();

-- Das Protokoll selbst: löschen nur nach Ablauf der Aufbewahrung.
CREATE FUNCTION patient.record_undeletable() RETURNS trigger AS $$
BEGIN
  IF patient.retention_expired(OLD.id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Ein Patientenprotokoll lässt sich erst nach Ablauf der Aufbewahrung löschen.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER records_undeletable
  BEFORE DELETE ON patient.records
  FOR EACH ROW EXECUTE FUNCTION patient.record_undeletable();
CREATE TRIGGER records_untruncatable
  BEFORE TRUNCATE ON patient.records
  FOR EACH STATEMENT EXECUTE FUNCTION patient.append_only();

-- Löscht alle Protokolle, deren Aufbewahrung abgelaufen ist, mit Werten,
-- Änderungsverlauf, Versorgungskette, Nachträgen, PDF/A und
-- Lesezugriffs-Protokoll (Voraussetzung 7). Läuft als Eigentümer, damit die
-- Rolle des Patientenmoduls nur genau das darf und sonst nichts löscht; die
-- Frist kommt aus der Datenbank, nicht vom Aufrufer. Liefert jeden
-- Rahmeneinsatz, dessen Aufbewahrung abgelaufen ist, mit der Zahl der jetzt
-- gelöschten Protokolle: Danach vernichtet die App seinen Schlüssel, und
-- damit sind auch alte Sicherungen unlesbar.
CREATE FUNCTION patient.purge_expired()
  RETURNS TABLE (frame_operation_id uuid, records integer)
  SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  expired uuid[];
  purged uuid[];
BEGIN
  SELECT coalesce(array_agg(f.id ORDER BY f.closed_at, f.id), '{}') INTO expired
    FROM public.frame_operations f
   WHERE f.status = 'closed' AND f.closed_at < now() - interval '10 years';
  SELECT coalesce(array_agg(r.id), '{}') INTO purged
    FROM patient.records r WHERE r.frame_operation_id = ANY (expired);
  RETURN QUERY
    SELECT e.id,
           (SELECT count(*)::integer FROM patient.records r
             WHERE r.frame_operation_id = e.id)
      FROM unnest(expired) WITH ORDINALITY AS e(id, n)
     ORDER BY e.n;
  DELETE FROM patient.read_log WHERE record_id = ANY (purged);
  DELETE FROM patient.record_values WHERE record_id = ANY (purged);
  DELETE FROM patient.record_holders WHERE record_id = ANY (purged);
  DELETE FROM patient.record_addenda WHERE record_id = ANY (purged);
  DELETE FROM patient.record_archives WHERE record_id = ANY (purged);
  DELETE FROM patient.records WHERE id = ANY (purged);
END;
$$ LANGUAGE plpgsql;

REVOKE ALL ON FUNCTION patient.purge_expired() FROM PUBLIC;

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
    'patientenprotokolle-gelöscht'));

-- Auskunft an Patienten: Die Suche steht im Systemprotokoll, ohne Suchbegriff.
ALTER TABLE system_log DROP CONSTRAINT system_log_kind_check;
ALTER TABLE system_log ADD CONSTRAINT system_log_kind_check
  CHECK (kind IN (
    'fahrzeug-angelegt',
    'fahrzeug-geändert',
    'fahrzeug-deaktiviert',
    'fahrzeug-reaktiviert',
    'fahrzeugart-angelegt',
    'fahrzeugart-geändert',
    'fahrzeugart-deaktiviert',
    'fahrzeugart-reaktiviert',
    'gliederung-angelegt',
    'gliederung-geändert',
    'gliederung-deaktiviert',
    'gliederung-reaktiviert',
    'anmeldung-erfolgreich',
    'anmeldung-fehlgeschlagen',
    'anmeldung-gesperrt',
    'nutzer-angelegt',
    'nutzer-rolle-geändert',
    'nutzer-passwort-zurückgesetzt',
    'nutzer-passwort-geändert',
    'nutzer-deaktiviert',
    'nutzer-reaktiviert',
    'nutzer-gelöscht',
    'nutzer-entsperrt',
    'nutzer-passkey-hinzugefügt',
    'nutzer-passkey-entfernt',
    'nutzer-einrichtungslink-erzeugt',
    'nutzer-einrichtungslink-widerrufen',
    '2fa-eingerichtet',
    '2fa-abgeschaltet',
    '2fa-zurückgesetzt',
    'wiederherstellungscodes-erzeugt',
    'wiederherstellungscode-genutzt',
    'einstellung-geändert',
    'patientenauskunft'));
