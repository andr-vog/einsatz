-- Dienstvorbereitung (Backlog 15): Ein Rahmeneinsatz kann vor seinem Beginn
-- in Vorbereitung ('planned') sein, ohne ETB. Optional mit geplantem Beginn;
-- eine Vorbereitung, die nie eröffnet wird, wird als „nicht durchgeführt“
-- abgeschlossen. Bestehende Rahmeneinsätze bleiben aktiv bzw. abgeschlossen.
ALTER TABLE frame_operations DROP CONSTRAINT frame_operations_status_check;
ALTER TABLE frame_operations ADD CONSTRAINT frame_operations_status_check
  CHECK (status IN ('planned', 'active', 'closed'));

ALTER TABLE frame_operations ADD COLUMN planned_start timestamptz;
ALTER TABLE frame_operations
  ADD COLUMN not_conducted boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT frame_operations_not_conducted_check
    CHECK (NOT not_conducted OR status = 'closed');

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
    'dienst-nicht-durchgeführt'));
