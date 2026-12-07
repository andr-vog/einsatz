-- Helfer über das Konto (Spezifikation 24, Etappe 2): Wer mit seinem Konto
-- auf ein Fahrzeug oder einen Trupp eingeteilt ist, erfasst Patienten unter
-- „Mein Dienst“ ohne Helfergerät-QR. Technisch bekommt er dafür je Fahrzeug
-- ein Helfergerät, das an seinem Konto hängt (user_id) und keine eigene
-- Sitzung hat; es gilt nur, solange die Einteilung besteht. So bleiben die
-- Regeln des Patientenprotokolls (nur eigene, bis 20 Minuten nach Übergabe
-- oder Abschluss) unverändert.
ALTER TABLE patient_devices
  ADD COLUMN user_id uuid REFERENCES users (id),
  ADD CONSTRAINT patient_devices_user_check
    CHECK (user_id IS NULL
           OR (kind = 'helfer' AND frame_operation_vehicle_id IS NOT NULL));
CREATE UNIQUE INDEX patient_devices_user_vehicle_idx
  ON patient_devices (user_id, frame_operation_vehicle_id)
  WHERE user_id IS NOT NULL AND revoked_at IS NULL;

-- Der Helfergerät-QR entfällt ohne Übergang (Andreas, 06.12.2026): Noch
-- angemeldete Helfergeräte und offene Codes gelten nicht mehr. Ihre Einträge
-- bleiben als Urheber stehen.
UPDATE patient_devices
   SET revoked_at = now(), revoked_by = 'Helfergerät-QR entfällt'
 WHERE kind = 'helfer' AND revoked_at IS NULL;
