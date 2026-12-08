-- „2FA für alle“ (Migration 033) wirkt seit Migration 092 auf keine Rolle
-- mehr: Admin und Führung brauchen den zweiten Faktor immer, Helfer nie bei
-- der Anmeldung, Funktionskonten melden sich per Passkey an. Der Schalter
-- entfällt.
ALTER TABLE app_settings DROP COLUMN two_factor_for_all;
