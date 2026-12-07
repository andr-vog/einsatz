-- Funktionskonten für ortsfeste Geräte (Spezifikation 24, Etappe 3): Konten
-- ohne Person, je Gerät eines, z. B. der Fernseher im ELW („ELW-Anzeige“).
-- Sie melden sich nur per Passkey an, eingerichtet über einen Einmallink, und
-- haben keine Rechte außer dem, was ihre Zuteilung im Rahmeneinsatz gibt.
-- Die Art legt fest, was das Gerät dort tut; die Anzeige zeigt das Dashboard.
-- UHS- und BR-Tablet folgen.
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'fuehrung', 'mitarbeit', 'einsatzleiter_mobil',
                  'helfer', 'funktion'));

ALTER TABLE users
  ADD COLUMN device_kind text
    CHECK (device_kind IN ('anzeige', 'uhs', 'bereitstellungsraum'));
ALTER TABLE users ADD CONSTRAINT users_function_device_check
  CHECK ((role = 'funktion') = (device_kind IS NOT NULL));

-- Zuteilung eines Funktionskontos an einen Rahmeneinsatz, je Dienst durch die
-- Führung. Ein Gerät ist höchstens einem Rahmeneinsatz zugeteilt; ein Wechsel
-- beendet die alte Zuteilung (nur anhängen, nichts wird überschrieben).
-- `station_id` bleibt bei der Anzeige leer; UHS- und BR-Tablet bekommen
-- dort ihre Stelle.
CREATE TABLE device_allocations (
  id                 uuid PRIMARY KEY,
  frame_operation_id uuid NOT NULL REFERENCES frame_operations (id) ON DELETE CASCADE,
  user_id            uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  station_id         uuid REFERENCES stations (id) ON DELETE CASCADE,
  started_at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  started_by         text NOT NULL,
  ended_at           timestamptz,
  ended_by           text,
  CHECK ((ended_at IS NULL) = (ended_by IS NULL))
);
CREATE UNIQUE INDEX device_allocations_open_idx
  ON device_allocations (user_id) WHERE ended_at IS NULL;
CREATE INDEX device_allocations_frame_operation_idx
  ON device_allocations (frame_operation_id);
