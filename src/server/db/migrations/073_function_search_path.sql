-- Security-Check 4, Fund 1: Die Schutz-Trigger und die Funktionen des
-- Patientenschemas suchten Tabellen und Typen über den Suchpfad der Sitzung.
-- PostgreSQL durchsucht dabei das temporäre Schema zuerst, auch vor
-- pg_catalog, solange der Suchpfad es nicht selbst nennt, und anlegen darf
-- dort jede Rolle:
--
-- - Eine temporäre Tabelle `frame_operations` trat an die Stelle der echten.
--   `journal_undeletable()` hielt den Rahmeneinsatz dann für gelöscht und
--   ließ die Laufzeit-Rolle ETB-Einträge löschen.
-- - Ein Typ `text` in pg_temp trat an die Stelle von pg_catalog.text. Die
--   SECURITY-DEFINER-Funktion `patient.refuse_closed_record()` wertete seine
--   Prüfbedingung als Eigentümer aus: Code der Patientenrolle lief als
--   Eigentümer.
-- - Die Trigger einer Lösch-Kaskade laufen als Eigentümer der Tabelle. Über
--   eine temporäre Sicht `journal_entries` lief so auch Code der
--   Laufzeit-Rolle als Eigentümer.
--
-- Jede Funktion bekommt deshalb einen festen Suchpfad mit pg_temp am Ende;
-- `SET search_path = pg_catalog, public` allein genügt nicht. Neue
-- Funktionen nennen ihn an CREATE FUNCTION selbst, auch bei CREATE OR
-- REPLACE, das ihn sonst wieder löscht. Ein Test prüft jede Funktion.

-- Schutz neben der App in `public`.
ALTER FUNCTION deleted_usernames_fixed() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION frame_operation_archives_immutable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION frame_operation_closed_at_fixed() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION frame_operation_closed_at_on_insert() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION frame_operation_log_immutable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION frame_operation_stays_closed() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION frame_operation_vehicles_undeletable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION frame_operations_undeletable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION incidents_map_symbol_same_frame() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION incidents_undeletable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION journal_entry_fixed() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION journal_revisions_undeletable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION journal_undeletable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION master_data_undeletable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION patient_devices_undeletable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION patient_record_templates_undeletable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION patient_record_versions_immutable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION refuse_closed_frame_operation() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION room_devices_undeletable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION sections_undeletable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION staging_stays_undeletable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION stations_map_symbol_same_frame() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION system_log_immutable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION system_log_login_retention() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION username_not_deleted() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION users_undeletable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION view_link_revocation_final() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION view_links_undeletable() SET search_path = pg_catalog, public, pg_temp;

-- Nummer des Rahmeneinsatzes.
ALTER FUNCTION frame_operation_year(timestamptz) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION frame_operations_assign_number() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION frame_operations_next_number(integer) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION frame_operations_number_fixed() SET search_path = pg_catalog, public, pg_temp;

-- Patientenschema; fünf davon sind SECURITY DEFINER.
ALTER FUNCTION patient.append_only() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION patient.purge_expired() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION patient.read_log_immutable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION patient.record_fixed() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION patient.record_holder_fixed() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION patient.record_undeletable() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION patient.refuse_archive_while_running() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION patient.refuse_closed_frame_operation() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION patient.refuse_closed_record() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION patient.retention_expired(uuid) SET search_path = pg_catalog, public, pg_temp;
