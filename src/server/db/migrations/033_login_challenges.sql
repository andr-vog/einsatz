-- Vor-Anmeldung (Backlog 02): Nach richtigem Passwort hält sie für 5 Minuten
-- fest, wer sich gerade anmeldet, bis der zweite Faktor stimmt oder TOTP
-- eingerichtet ist. Nur der Hash des Tokens liegt hier, wie bei Sitzungen.
CREATE TABLE login_challenges (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  purpose    text NOT NULL CHECK (purpose IN ('zweiter-faktor', 'einrichtung')),
  attempts   integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL
);

CREATE INDEX login_challenges_expires_idx ON login_challenges (expires_at);

-- Einstellungen der Anwendung, genau eine Zeile.
CREATE TABLE app_settings (
  id                 boolean PRIMARY KEY DEFAULT true CHECK (id),
  two_factor_for_all boolean NOT NULL DEFAULT false
);
INSERT INTO app_settings DEFAULT VALUES;

-- Für Admin und Führung ist der zweite Faktor ab jetzt Pflicht. Ihre
-- laufenden Sitzungen enden, damit sie sich beim nächsten Mal mit zweitem
-- Faktor anmelden (oder ihn einrichten).
DELETE FROM sessions
 WHERE user_id IN (SELECT id FROM users WHERE role IN ('admin', 'fuehrung'));
