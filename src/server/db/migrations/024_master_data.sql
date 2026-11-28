-- Stammdaten: Gliederungen und Fahrzeuge. Sie werden nie gelöscht, nur
-- deaktiviert; die Trigger sperren DELETE und TRUNCATE.
CREATE TABLE organizational_units (
  id         uuid PRIMARY KEY,
  name       text NOT NULL CHECK (length(btrim(name)) > 0),
  kind       text NOT NULL CHECK (kind IN ('ortsverein', 'bereitschaft', 'seg', 'sonstige')),
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX organizational_units_name_idx
  ON organizational_units (lower(name));

CREATE TABLE vehicles (
  id                     uuid PRIMARY KEY,
  call_sign              text NOT NULL CHECK (length(btrim(call_sign)) > 0),
  vehicle_type           text NOT NULL CHECK (vehicle_type IN
                           ('KTW', 'RTW', 'NEF', 'GW-San', 'ELW', 'MTW', 'sonstiges')),
  organizational_unit_id uuid REFERENCES organizational_units (id),
  default_leaders        integer NOT NULL CHECK (default_leaders BETWEEN 0 AND 99),
  default_sub_leaders    integer NOT NULL CHECK (default_sub_leaders BETWEEN 0 AND 99),
  default_crew           integer NOT NULL CHECK (default_crew BETWEEN 0 AND 99),
  composition            jsonb,
  traccar_device_id      integer CHECK (traccar_device_id > 0),
  traccar_device_name    text,
  active                 boolean NOT NULL DEFAULT true,
  created_at             timestamptz NOT NULL DEFAULT now(),
  CHECK ((traccar_device_id IS NULL) = (traccar_device_name IS NULL))
);

CREATE UNIQUE INDEX vehicles_call_sign_idx ON vehicles (lower(call_sign));
-- Ein Traccar-Gerät gehört höchstens einem aktiven Fahrzeug.
CREATE UNIQUE INDEX vehicles_traccar_device_idx
  ON vehicles (traccar_device_id) WHERE active;

CREATE FUNCTION master_data_undeletable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Stammdaten lassen sich nicht löschen, nur deaktivieren.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER organizational_units_undeletable
  BEFORE DELETE ON organizational_units
  FOR EACH ROW EXECUTE FUNCTION master_data_undeletable();
CREATE TRIGGER organizational_units_untruncatable
  BEFORE TRUNCATE ON organizational_units
  FOR EACH STATEMENT EXECUTE FUNCTION master_data_undeletable();
CREATE TRIGGER vehicles_undeletable
  BEFORE DELETE ON vehicles
  FOR EACH ROW EXECUTE FUNCTION master_data_undeletable();
CREATE TRIGGER vehicles_untruncatable
  BEFORE TRUNCATE ON vehicles
  FOR EACH STATEMENT EXECUTE FUNCTION master_data_undeletable();
