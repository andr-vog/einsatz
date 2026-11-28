-- Zuweisung: welche Nutzer mit der Rolle Mitarbeit in einem Einsatz
-- mitarbeiten. Zuweisen und Entziehen stehen im technischen Einsatzprotokoll.
CREATE TABLE operation_members (
  operation_id uuid NOT NULL REFERENCES operations (id) ON DELETE RESTRICT,
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  assigned_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (operation_id, user_id)
);

CREATE INDEX operation_members_user_idx ON operation_members (user_id);

ALTER TABLE operation_log DROP CONSTRAINT operation_log_kind_check;
ALTER TABLE operation_log ADD CONSTRAINT operation_log_kind_check
  CHECK (kind IN (
    'gerätelinks-eingeschaltet',
    'gerätelinks-ausgeschaltet',
    'traccar-zugeordnet',
    'traccar-gelöst',
    'traccar-veraltet',
    'traccar-live',
    'mitarbeit-zugewiesen',
    'mitarbeit-entzogen'));
