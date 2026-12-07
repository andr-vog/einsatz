-- UHS über das Konto (Spezifikation 24, Etappe 2): Wer in eine UHS
-- eingeteilt ist, arbeitet dort mit seinem Konto, als UHS-Helfer oder als
-- UHS-Leitung. Technisch bekommt er dafür ein UHS-Gerät dieser UHS, das an
-- seinem Konto hängt und nur gilt, solange die Einteilung besteht; die
-- Rolle folgt der Einteilung, sie steht nicht hier.
ALTER TABLE patient_devices DROP CONSTRAINT patient_devices_user_check;
ALTER TABLE patient_devices ADD CONSTRAINT patient_devices_user_check
  CHECK (user_id IS NULL
         OR (kind = 'helfer' AND frame_operation_vehicle_id IS NOT NULL)
         OR (kind = 'uhs' AND station_id IS NOT NULL
             AND frame_operation_vehicle_id IS NULL));

DROP INDEX patient_devices_user_vehicle_idx;
CREATE UNIQUE INDEX patient_devices_user_place_idx
  ON patient_devices (user_id, COALESCE(frame_operation_vehicle_id, station_id))
  WHERE user_id IS NOT NULL AND revoked_at IS NULL;

-- Ein UHS-Gerät am Konto trägt den Namen der Person und hat keine PIN: Es ist
-- ihr eigenes Handy, ohne Bildschirmsperre. Die beiden Regeln aus Migration
-- 067 gelten deshalb nur für UHS-Tablets.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'patient_devices'::regclass AND contype = 'c'
       AND (pg_get_constraintdef(oid) LIKE '%holder_name IS NULL%'
            OR pg_get_constraintdef(oid) LIKE '%pin_hash IS NOT NULL%')
  LOOP
    EXECUTE format('ALTER TABLE patient_devices DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE patient_devices
  ADD CONSTRAINT patient_devices_uhs_holder_check
    CHECK (kind = 'helfer' OR holder_name IS NULL OR user_id IS NOT NULL),
  ADD CONSTRAINT patient_devices_uhs_pin_check
    CHECK (kind = 'helfer' OR session_hash IS NULL OR pin_hash IS NOT NULL
           OR user_id IS NOT NULL);
