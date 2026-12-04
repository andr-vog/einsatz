-- Security-Audit 2 M2: Ein Browser, in dem sich ein Konto schon einmal
-- vollständig angemeldet hat, ist für dieses Konto ein bekanntes Gerät. Die
-- Kontosperre nach Fehlversuchen gilt dort nicht; stattdessen zählt das
-- Gerät seine eigenen Fehlversuche und wird nach zehn vergessen. So sperrt
-- niemand von außen ein Konto für die Geräte aus, mit denen es arbeitet.
-- Gespeichert ist nur der SHA-256 des Gerätetokens aus dem Cookie.
CREATE TABLE known_devices (
  token_hash    text NOT NULL,
  user_id       uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  failures      integer NOT NULL DEFAULT 0,
  last_login_at timestamptz NOT NULL,
  PRIMARY KEY (token_hash, user_id)
);
CREATE INDEX known_devices_user_id ON known_devices (user_id);
