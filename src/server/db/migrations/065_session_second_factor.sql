-- Patientenprotokoll (Spezifikation 20, Voraussetzung 10): Ob eine Sitzung
-- mit zweitem Faktor (TOTP, Wiederherstellungscode oder Passkey) entstand.
-- An Patientenprotokolle kommt nur eine solche Sitzung; bestehende Sitzungen
-- gelten vorsichtshalber als ohne.
ALTER TABLE sessions ADD COLUMN second_factor boolean NOT NULL DEFAULT false;
