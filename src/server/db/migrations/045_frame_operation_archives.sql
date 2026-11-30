-- Einsatzabschluss mit PDF/A-Archiv (Backlog 11): je abgeschlossenem
-- Rahmeneinsatz genau ein Archiv-PDF mit seiner Prüfsumme. Der Abschluss ist
-- endgültig, eine zweite Fassung gibt es nicht. Ändern, Löschen und Leeren
-- sperren die Trigger auch an der Anwendung vorbei.
CREATE TABLE frame_operation_archives (
  frame_operation_id uuid PRIMARY KEY
                     REFERENCES frame_operations (id) ON DELETE RESTRICT,
  created_at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by         text,
  sha256             text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  pdf                bytea NOT NULL
);

CREATE FUNCTION frame_operation_archives_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Das Archiv eines Rahmeneinsatzes ist nicht änderbar.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER frame_operation_archives_immutable
  BEFORE UPDATE OR DELETE ON frame_operation_archives
  FOR EACH ROW EXECUTE FUNCTION frame_operation_archives_immutable();

CREATE TRIGGER frame_operation_archives_untruncatable
  BEFORE TRUNCATE ON frame_operation_archives
  FOR EACH STATEMENT EXECUTE FUNCTION frame_operation_archives_immutable();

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
    'archiv-fehlgeschlagen'));

-- Wann und von wem ein Rahmeneinsatz abgeschlossen wurde, für den Kopf des
-- Archivs. Bisher abgeschlossene bekommen den Zeitpunkt ihres Eintrags
-- „Rahmeneinsatz geschlossen“, Einzeleinsätze den ihres Einsatzes und nicht
-- durchgeführte den aus dem technischen Protokoll.
ALTER TABLE frame_operations
  ADD COLUMN closed_at timestamptz,
  ADD COLUMN closed_by text;

UPDATE frame_operations o SET closed_at = (
    SELECT max(e.created_at) FROM journal_entries e
     WHERE e.frame_operation_id = o.id AND e.incident_id IS NULL
       AND e.type = 'rahmeneinsatz-geschlossen')
 WHERE o.status = 'closed' AND o.kind = 'frame' AND NOT o.not_conducted;

UPDATE frame_operations o SET closed_at = i.closed_at, closed_by = i.closed_by
  FROM incidents i
 WHERE i.frame_operation_id = o.id AND o.status = 'closed' AND o.kind = 'single';

UPDATE frame_operations o SET closed_at = l.occurred_at, closed_by = l.actor
  FROM frame_operation_log l
 WHERE l.frame_operation_id = o.id AND o.not_conducted
   AND l.kind = 'dienst-nicht-durchgeführt';
