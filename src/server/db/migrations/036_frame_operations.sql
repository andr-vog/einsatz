-- Der bisherige Einsatz heißt jetzt Rahmeneinsatz (Backlog 13); darunter
-- folgt später die neue Ebene Einsatz. Reine Umbenennung: Tabellen, Spalten,
-- Indexe, Constraints, Funktionen und Trigger bekommen den neuen Namen, die
-- Daten und alle IDs (auch die Token der Ansichtslinks) bleiben, wie sie sind.

-- Tabellen
ALTER TABLE operations RENAME TO frame_operations;
ALTER TABLE operation_log RENAME TO frame_operation_log;
ALTER TABLE operation_members RENAME TO frame_operation_members;
ALTER TABLE operation_vehicles RENAME TO frame_operation_vehicles;

-- Spalten
ALTER TABLE journal_entries RENAME COLUMN operation_id TO frame_operation_id;
ALTER TABLE map_symbols RENAME COLUMN operation_id TO frame_operation_id;
ALTER TABLE areas RENAME COLUMN operation_id TO frame_operation_id;
ALTER TABLE kml_overlays RENAME COLUMN operation_id TO frame_operation_id;
ALTER TABLE image_overlays RENAME COLUMN operation_id TO frame_operation_id;
ALTER TABLE view_links RENAME COLUMN operation_id TO frame_operation_id;
ALTER TABLE stations RENAME COLUMN operation_id TO frame_operation_id;
ALTER TABLE frame_operation_log RENAME COLUMN operation_id TO frame_operation_id;
ALTER TABLE frame_operation_members RENAME COLUMN operation_id TO frame_operation_id;
ALTER TABLE frame_operation_vehicles RENAME COLUMN operation_id TO frame_operation_id;

-- Constraints (Primär- und Fremdschlüssel, Eindeutigkeit, Prüfungen)
ALTER TABLE frame_operations RENAME CONSTRAINT operations_pkey TO frame_operations_pkey;
ALTER TABLE frame_operations RENAME CONSTRAINT operations_name_check TO frame_operations_name_check;
ALTER TABLE frame_operations RENAME CONSTRAINT operations_status_check TO frame_operations_status_check;
ALTER TABLE journal_entries RENAME CONSTRAINT journal_entries_operation_id_fkey TO journal_entries_frame_operation_id_fkey;
ALTER TABLE journal_entries RENAME CONSTRAINT journal_entries_operation_id_number_key TO journal_entries_frame_operation_id_number_key;
ALTER TABLE map_symbols RENAME CONSTRAINT map_symbols_operation_id_fkey TO map_symbols_frame_operation_id_fkey;
ALTER TABLE areas RENAME CONSTRAINT areas_operation_id_fkey TO areas_frame_operation_id_fkey;
ALTER TABLE kml_overlays RENAME CONSTRAINT kml_overlays_operation_id_fkey TO kml_overlays_frame_operation_id_fkey;
ALTER TABLE image_overlays RENAME CONSTRAINT image_overlays_operation_id_fkey TO image_overlays_frame_operation_id_fkey;
ALTER TABLE view_links RENAME CONSTRAINT view_links_operation_id_fkey TO view_links_frame_operation_id_fkey;
ALTER TABLE stations RENAME CONSTRAINT stations_operation_id_fkey TO stations_frame_operation_id_fkey;
ALTER TABLE frame_operation_log RENAME CONSTRAINT operation_log_pkey TO frame_operation_log_pkey;
ALTER TABLE frame_operation_log RENAME CONSTRAINT operation_log_kind_check TO frame_operation_log_kind_check;
ALTER TABLE frame_operation_log RENAME CONSTRAINT operation_log_operation_id_fkey TO frame_operation_log_frame_operation_id_fkey;
ALTER TABLE frame_operation_members RENAME CONSTRAINT operation_members_pkey TO frame_operation_members_pkey;
ALTER TABLE frame_operation_members RENAME CONSTRAINT operation_members_operation_id_fkey TO frame_operation_members_frame_operation_id_fkey;
ALTER TABLE frame_operation_members RENAME CONSTRAINT operation_members_user_id_fkey TO frame_operation_members_user_id_fkey;
ALTER TABLE frame_operation_vehicles RENAME CONSTRAINT operation_vehicles_pkey TO frame_operation_vehicles_pkey;
ALTER TABLE frame_operation_vehicles RENAME CONSTRAINT operation_vehicles_check TO frame_operation_vehicles_check;
ALTER TABLE frame_operation_vehicles RENAME CONSTRAINT operation_vehicles_crew_check TO frame_operation_vehicles_crew_check;
ALTER TABLE frame_operation_vehicles RENAME CONSTRAINT operation_vehicles_leaders_check TO frame_operation_vehicles_leaders_check;
ALTER TABLE frame_operation_vehicles RENAME CONSTRAINT operation_vehicles_sub_leaders_check TO frame_operation_vehicles_sub_leaders_check;
ALTER TABLE frame_operation_vehicles RENAME CONSTRAINT operation_vehicles_speech_request_check TO frame_operation_vehicles_speech_request_check;
ALTER TABLE frame_operation_vehicles RENAME CONSTRAINT operation_vehicles_status_check TO frame_operation_vehicles_status_check;
ALTER TABLE frame_operation_vehicles RENAME CONSTRAINT operation_vehicles_map_symbol_id_fkey TO frame_operation_vehicles_map_symbol_id_fkey;
ALTER TABLE frame_operation_vehicles RENAME CONSTRAINT operation_vehicles_operation_id_fkey TO frame_operation_vehicles_frame_operation_id_fkey;
ALTER TABLE frame_operation_vehicles RENAME CONSTRAINT operation_vehicles_vehicle_id_fkey TO frame_operation_vehicles_vehicle_id_fkey;

-- Indexe ohne Constraint
ALTER INDEX map_symbols_operation_idx RENAME TO map_symbols_frame_operation_idx;
ALTER INDEX areas_operation_idx RENAME TO areas_frame_operation_idx;
ALTER INDEX kml_overlays_operation_idx RENAME TO kml_overlays_frame_operation_idx;
ALTER INDEX image_overlays_operation_idx RENAME TO image_overlays_frame_operation_idx;
ALTER INDEX view_links_operation_id_idx RENAME TO view_links_frame_operation_id_idx;
ALTER INDEX stations_operation_name_idx RENAME TO stations_frame_operation_name_idx;
ALTER INDEX operation_log_operation_idx RENAME TO frame_operation_log_frame_operation_idx;
ALTER INDEX operation_members_user_idx RENAME TO frame_operation_members_user_idx;
ALTER INDEX operation_vehicles_operation_idx RENAME TO frame_operation_vehicles_frame_operation_idx;
ALTER INDEX operation_vehicles_deployed_idx RENAME TO frame_operation_vehicles_deployed_idx;
ALTER INDEX operation_vehicles_map_symbol_idx RENAME TO frame_operation_vehicles_map_symbol_idx;

-- Funktionen und Trigger: Rümpfe, die Tabellen nennen oder vom Einsatz
-- sprechen, werden neu angelegt; die Trigger folgen der umbenannten Funktion.
ALTER FUNCTION operations_undeletable() RENAME TO frame_operations_undeletable;
CREATE OR REPLACE FUNCTION frame_operations_undeletable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Rahmeneinsätze lassen sich nicht löschen; einen versehentlich angelegten Rahmeneinsatz leer abschließen.';
END;
$$ LANGUAGE plpgsql;
ALTER TRIGGER operations_undeletable ON frame_operations RENAME TO frame_operations_undeletable;
ALTER TRIGGER operations_untruncatable ON frame_operations RENAME TO frame_operations_untruncatable;

ALTER FUNCTION operation_log_immutable() RENAME TO frame_operation_log_immutable;
ALTER TRIGGER operation_log_immutable ON frame_operation_log RENAME TO frame_operation_log_immutable;
ALTER TRIGGER operation_log_untruncatable ON frame_operation_log RENAME TO frame_operation_log_untruncatable;

ALTER FUNCTION operation_vehicles_undeletable() RENAME TO frame_operation_vehicles_undeletable;
CREATE OR REPLACE FUNCTION frame_operation_vehicles_undeletable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND NOT EXISTS (SELECT 1 FROM frame_operations WHERE id = OLD.frame_operation_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Eingesetzte Fahrzeuge lassen sich nicht löschen, nur herauslösen.';
END;
$$ LANGUAGE plpgsql;
ALTER TRIGGER operation_vehicles_undeletable ON frame_operation_vehicles RENAME TO frame_operation_vehicles_undeletable;
ALTER TRIGGER operation_vehicles_untruncatable ON frame_operation_vehicles RENAME TO frame_operation_vehicles_untruncatable;
