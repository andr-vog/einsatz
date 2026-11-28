-- Rollenmodell (Backlog 02): Admin, Führung, Mitarbeit, Einsatzleiter mobil.
-- Bisherige Nutzer durften alles außer der Admin-Seiten und werden Führung.
ALTER TABLE users DROP CONSTRAINT users_role_check;
UPDATE users SET role = 'fuehrung' WHERE role = 'user';
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'fuehrung', 'mitarbeit', 'einsatzleiter_mobil'));
