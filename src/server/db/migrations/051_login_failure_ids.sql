-- Ein Versuch der Passwort-Anmeldung zählt schon vor der Prüfung als
-- Fehlversuch; ein richtiges Passwort nimmt genau seine Zeile wieder zurück.
ALTER TABLE login_failures
  ADD COLUMN id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY;
