-- Fahrzeugarten als Stammdaten (Spezifikation 19) statt der festen Liste im
-- CHECK von vehicles.vehicle_type. Wie Gliederungen nie gelöscht, nur
-- deaktiviert. Fahrzeuge verweisen über den Namen; eine Umbenennung zieht
-- über ON UPDATE CASCADE mit. Die Momentaufnahme in operation_vehicles bleibt
-- Text und ändert sich nicht.
CREATE TABLE vehicle_types (
  id         uuid PRIMARY KEY,
  name       text NOT NULL UNIQUE CHECK (length(btrim(name)) > 0),
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX vehicle_types_name_idx ON vehicle_types (lower(name));

INSERT INTO vehicle_types (id, name)
SELECT gen_random_uuid(), name
FROM unnest(ARRAY['KTW', 'RTW', 'NEF', 'GW-San', 'ELW', 'MTW', 'sonstiges'])
  AS t (name);

ALTER TABLE vehicles DROP CONSTRAINT vehicles_vehicle_type_check;
ALTER TABLE vehicles
  ADD CONSTRAINT vehicles_vehicle_type_fkey
  FOREIGN KEY (vehicle_type) REFERENCES vehicle_types (name)
  ON UPDATE CASCADE;

CREATE TRIGGER vehicle_types_undeletable
  BEFORE DELETE ON vehicle_types
  FOR EACH ROW EXECUTE FUNCTION master_data_undeletable();
CREATE TRIGGER vehicle_types_untruncatable
  BEFORE TRUNCATE ON vehicle_types
  FOR EACH STATEMENT EXECUTE FUNCTION master_data_undeletable();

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
    'nutzer-entsperrt',
    '2fa-eingerichtet',
    '2fa-abgeschaltet',
    '2fa-zurückgesetzt',
    'wiederherstellungscodes-erzeugt',
    'wiederherstellungscode-genutzt',
    'einstellung-geändert'));
