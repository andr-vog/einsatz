-- Patientenprotokoll (Spezifikation 20): Helfer über das Fahrzeug
-- (Andreas, 06.12.2026). Ein Helfergerät kann fest einem eingesetzten
-- Fahrzeug des Rahmeneinsatzes zugeteilt sein. Ist das Fahrzeug einem
-- Einsatz zugewiesen (alarmiert), legt das Gerät Protokolle zu diesem
-- Einsatz an; andere Einsätze sieht es nicht.
--
-- Die Zuteilung wählt die Führung beim Erzeugen des QR-Codes; sie bleibt für
-- die ganze Anmeldung. Der Fremdschlüssel über (id, frame_operation_id)
-- hält das Fahrzeug im Rahmeneinsatz des Geräts.

ALTER TABLE frame_operation_vehicles
  ADD CONSTRAINT frame_operation_vehicles_id_frame_operation_key
    UNIQUE (id, frame_operation_id);

ALTER TABLE patient_devices
  ADD COLUMN frame_operation_vehicle_id uuid,
  ADD CONSTRAINT patient_devices_vehicle_fkey
    FOREIGN KEY (frame_operation_vehicle_id, frame_operation_id)
    REFERENCES frame_operation_vehicles (id, frame_operation_id),
  ADD CONSTRAINT patient_devices_vehicle_helper_check
    CHECK (kind = 'helfer' OR frame_operation_vehicle_id IS NULL);

CREATE INDEX patient_devices_vehicle_idx
  ON patient_devices (frame_operation_vehicle_id)
  WHERE frame_operation_vehicle_id IS NOT NULL;
