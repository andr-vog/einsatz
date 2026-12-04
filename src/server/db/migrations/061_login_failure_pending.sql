-- Ein vorab gezählter Versuch der Passwort-Anmeldung ist „in Prüfung“, bis
-- feststeht, ob das Passwort falsch war. Die Sperre zählt nur bestätigte
-- Fehlversuche: Ein gleichzeitiger Versuch mit dem richtigen Passwort löst
-- sie nicht mit aus. Die Grenze für gleichzeitige Versuche zählt beide.
ALTER TABLE login_failures
  ADD COLUMN pending boolean NOT NULL DEFAULT false;
