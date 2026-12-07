-- Mitarbeit und Einsatzleiter mobil gehen in Helfer auf (Spezifikation 24,
-- Rollenmodell): Wer im ELW mitarbeitet, ist als Helfer in die Führung
-- eingeteilt (Führungsassistenz), die Mobilansicht steht allen offen, die die
-- Lage sehen. Beide Rollen gibt es nur noch an deaktivierten Konten, damit
-- ihre Namen in Protokollen weiter auf ein Konto zeigen; solche Konten lassen
-- sich in Helfer umwandeln oder löschen, aber nicht wieder aktivieren.
--
-- Noch aktive Konten mit einer der beiden Rollen werden hier deaktiviert, mit
-- je einem Eintrag im Systemprotokoll; ihre Anmeldungen enden.

INSERT INTO system_log (id, kind, actor, text)
SELECT gen_random_uuid(), 'nutzer-deaktiviert', NULL,
       format('Nutzer „%s“ deaktiviert: Die Rolle %s gibt es nicht mehr; als Helfer umwandeln',
              username,
              CASE role WHEN 'mitarbeit' THEN 'Mitarbeit' ELSE 'Einsatzleiter mobil' END)
  FROM users
 WHERE role IN ('mitarbeit', 'einsatzleiter_mobil') AND deactivated_at IS NULL
 ORDER BY username;

UPDATE users SET deactivated_at = now()
 WHERE role IN ('mitarbeit', 'einsatzleiter_mobil') AND deactivated_at IS NULL;

DELETE FROM sessions s USING users u
 WHERE s.user_id = u.id AND u.role IN ('mitarbeit', 'einsatzleiter_mobil');
DELETE FROM passkey_setup_links p USING users u
 WHERE p.user_id = u.id AND u.role IN ('mitarbeit', 'einsatzleiter_mobil')
   AND p.used_at IS NULL;

ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'fuehrung', 'helfer', 'funktion')
         OR (role IN ('mitarbeit', 'einsatzleiter_mobil')
             AND deactivated_at IS NOT NULL));

-- Die Zuweisung von Mitarbeit (Migration 028) ersetzt die Einteilung; was
-- zugewiesen war, steht im technischen Einsatzprotokoll.
CREATE OR REPLACE FUNCTION delete_exercise(frame_operation uuid) RETURNS void
  SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  is_exercise boolean;
BEGIN
  SELECT f.exercise INTO is_exercise FROM frame_operations f
   WHERE f.id = frame_operation FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Den Rahmeneinsatz gibt es nicht.' USING ERRCODE = 'EIN02';
  END IF;
  IF NOT is_exercise THEN
    RAISE EXCEPTION 'Nur Übungen lassen sich löschen.' USING ERRCODE = 'EIN02';
  END IF;
  IF EXISTS (SELECT 1 FROM patient.records r WHERE r.frame_operation_id = frame_operation) THEN
    RAISE EXCEPTION 'Die Übung hat noch Patientenprotokolle.' USING ERRCODE = 'EIN02';
  END IF;
  PERFORM set_config('einsatz.exercise_deletion', frame_operation::text, true);
  DELETE FROM staging_stays s WHERE s.frame_operation_id = frame_operation;
  DELETE FROM journal_entries j WHERE j.frame_operation_id = frame_operation;
  DELETE FROM frame_operation_vehicles v WHERE v.frame_operation_id = frame_operation;
  DELETE FROM incidents i WHERE i.frame_operation_id = frame_operation;
  DELETE FROM sections s WHERE s.frame_operation_id = frame_operation;
  DELETE FROM frame_operation_log l WHERE l.frame_operation_id = frame_operation;
  DELETE FROM frame_operation_archives a WHERE a.frame_operation_id = frame_operation;
  DELETE FROM frame_operations f WHERE f.id = frame_operation;
  PERFORM set_config('einsatz.exercise_deletion', '', true);
END;
$$ LANGUAGE plpgsql;

DROP TABLE frame_operation_members;
