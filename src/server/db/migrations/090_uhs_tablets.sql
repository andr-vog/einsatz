-- UHS-Tablet als Funktionskonto (Spezifikation 24, Etappe 3b): Das Tablet
-- einer UHS ist ein Funktionskonto der Art „uhs“, je Dienst einer UHS
-- zugeteilt. Wer es bedient, entsperrt es mit seinem Namen aus der Liste der
-- in diese UHS Eingeteilten und seiner persönlichen Tablet-PIN.

-- Die Tablet-PIN setzt jede Person selbst im eigenen Konto (scrypt mit Salz).
ALTER TABLE users ADD COLUMN device_pin_hash text;

-- Wer ein UHS-Tablet gerade bedient: seine Funktion in der UHS gilt dort.
ALTER TABLE patient_devices
  ADD COLUMN operator_user_id uuid REFERENCES users (id) ON DELETE SET NULL;
