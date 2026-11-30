-- Einzeleinsatz (Backlog 16), Nachtrag: wann ein Einzeleinsatz zum
-- Rahmeneinsatz erweitert wurde. Gesetzt in derselben Transaktion wie die
-- Umstellung von kind; daran erkennt die Anzeige, dass das Rahmen-ETB seine
-- Nummern weiter als „R …“ zeigt. Schon erweiterte bekommen den Zeitpunkt
-- ihres Eintrags „Zum Rahmeneinsatz erweitert“.
ALTER TABLE frame_operations ADD COLUMN expanded_at timestamptz;

UPDATE frame_operations o SET expanded_at = e.created_at
  FROM journal_entries e
 WHERE e.frame_operation_id = o.id AND e.incident_id IS NULL
   AND e.type = 'rahmeneinsatz-erweitert';

ALTER TABLE frame_operations ADD CONSTRAINT frame_operations_expanded_check
  CHECK (expanded_at IS NULL OR kind = 'frame');
