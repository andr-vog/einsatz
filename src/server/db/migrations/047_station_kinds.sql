-- Stellen bekommen eine Art (Spezifikation 19): allgemeine Stelle, UHS oder
-- Bereitstellungsraum. Bestehende Stellen bleiben allgemeine Stellen.
ALTER TABLE stations
  ADD COLUMN kind text NOT NULL DEFAULT 'stelle'
  CHECK (kind IN ('stelle', 'uhs', 'bereitstellungsraum'));
