-- Sicherheits-Review zu Backlog 02: Ein vorgemerktes TOTP-Geheimnis gehört
-- der Vor-Anmeldung oder der Sitzung, die die Einrichtung begonnen hat, und
-- verfällt mit ihr. Am Nutzer hing es für jeden sichtbar, der sich mit dem
-- Passwort anmeldete, auch nach Tagen noch.
ALTER TABLE users DROP COLUMN totp_pending_secret;

-- Bei der Anmeldung: verfällt mit der Vor-Anmeldung (5 Minuten).
-- totp_confirmed sagt, dass genau diese Vor-Anmeldung TOTP eingerichtet hat;
-- nur dann darf sie die Anmeldung abschließen.
ALTER TABLE login_challenges
  ADD COLUMN totp_pending_secret text,
  ADD COLUMN totp_confirmed boolean NOT NULL DEFAULT false;

-- Auf der Kontoseite: an die Sitzung gebunden, mit eigener Ablaufzeit.
ALTER TABLE sessions
  ADD COLUMN totp_pending_secret text,
  ADD COLUMN totp_pending_expires_at timestamptz,
  ADD CONSTRAINT sessions_totp_pending_complete
    CHECK ((totp_pending_secret IS NULL) = (totp_pending_expires_at IS NULL));
