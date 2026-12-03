-- Security-Audit N8: Ein Passwort, das ein Admin vergeben hat (Start-Passwort
-- beim Anlegen, Rücksetzung, Erst-Admin aus ADMIN_PASSWORD), ersetzt der
-- Nutzer bei der nächsten Anmeldung durch ein eigenes, noch vor dem zweiten
-- Faktor. Bestehende Konten behalten ihr Passwort.
ALTER TABLE users
  ADD COLUMN password_change_required boolean NOT NULL DEFAULT false;

-- Die Vor-Anmeldung für diesen Wechsel.
ALTER TABLE login_challenges DROP CONSTRAINT login_challenges_purpose_check;
ALTER TABLE login_challenges ADD CONSTRAINT login_challenges_purpose_check
  CHECK (purpose IN ('zweiter-faktor', 'einrichtung', 'passwort-aendern'));
