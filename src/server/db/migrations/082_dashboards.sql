-- Dashboards für den ELW (Spezifikation 23): benannte Zusammenstellungen von
-- Bausteinen in einem Raster, für jeden Rahmeneinsatz verwendbar. Der Aufbau
-- liegt als JSON vor; die App prüft ihn beim Speichern (parseLayout). Welches
-- Dashboard ein Bildschirm zeigt, merkt sich das Gerät, nicht der Server.
-- „Standard“ entsteht hier und lässt sich nicht löschen.

CREATE TABLE dashboards (
  id          uuid PRIMARY KEY,
  name        text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 60),
  layout      jsonb NOT NULL CHECK (jsonb_typeof(layout) = 'object'),
  is_standard boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text NOT NULL
);
CREATE UNIQUE INDEX dashboards_name_key ON dashboards (lower(name));
CREATE UNIQUE INDEX dashboards_one_standard ON dashboards (is_standard) WHERE is_standard;

CREATE FUNCTION dashboards_keep_standard() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Das Dashboard „Standard“ lässt sich nicht löschen.';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE TRIGGER dashboards_keep_standard BEFORE DELETE ON dashboards
  FOR EACH ROW WHEN (OLD.is_standard) EXECUTE FUNCTION dashboards_keep_standard();

INSERT INTO dashboards (id, name, layout, is_standard, updated_by)
VALUES ('5f0c3b8e-2d4a-4c1e-9a7b-6e1f2d3c4b5a', 'Standard', '{"widgets": [
  {"id": "fahrzeuge-1", "kind": "fahrzeuge", "x": 0, "y": 0, "w": 8, "h": 6,
   "settings": {"show": "alle", "states": [], "organizationalUnit": "", "vehicleType": "", "sort": "status", "size": "normal"}},
  {"id": "statusuebersicht-1", "kind": "statusuebersicht", "x": 8, "y": 0, "w": 4, "h": 2, "settings": {"states": []}},
  {"id": "patienten-1", "kind": "patienten", "x": 8, "y": 2, "w": 4, "h": 2, "settings": {}},
  {"id": "uhr-1", "kind": "uhr", "x": 8, "y": 4, "w": 4, "h": 2, "settings": {}},
  {"id": "einsaetze-1", "kind": "einsaetze", "x": 0, "y": 6, "w": 6, "h": 4, "settings": {"closedHours": 0, "section": ""}},
  {"id": "etb-1", "kind": "etb", "x": 6, "y": 6, "w": 6, "h": 4, "settings": {"count": 15, "show": "alle"}}
]}', true, 'System');

ALTER TABLE system_log DROP CONSTRAINT system_log_kind_check;
ALTER TABLE system_log ADD CONSTRAINT system_log_kind_check
  CHECK (kind IN (
    'fahrzeug-angelegt',
    'fahrzeug-geändert',
    'fahrzeug-deaktiviert',
    'fahrzeug-reaktiviert',
    'fahrzeugart-angelegt',
    'fahrzeugart-geändert',
    'fahrzeugart-deaktiviert',
    'fahrzeugart-reaktiviert',
    'gliederung-angelegt',
    'gliederung-geändert',
    'gliederung-deaktiviert',
    'gliederung-reaktiviert',
    'anmeldung-erfolgreich',
    'anmeldung-fehlgeschlagen',
    'anmeldung-gesperrt',
    'nutzer-angelegt',
    'nutzer-rolle-geändert',
    'nutzer-passwort-zurückgesetzt',
    'nutzer-passwort-geändert',
    'nutzer-deaktiviert',
    'nutzer-reaktiviert',
    'nutzer-gelöscht',
    'nutzer-entsperrt',
    'nutzer-passkey-hinzugefügt',
    'nutzer-passkey-entfernt',
    'nutzer-einrichtungslink-erzeugt',
    'nutzer-einrichtungslink-widerrufen',
    '2fa-eingerichtet',
    '2fa-abgeschaltet',
    '2fa-zurückgesetzt',
    'wiederherstellungscodes-erzeugt',
    'wiederherstellungscode-genutzt',
    'einstellung-geändert',
    'patientenauskunft',
    'aktualisierung-angefordert',
    'übung-gekennzeichnet',
    'übung-gelöscht',
    'dashboard-angelegt',
    'dashboard-geändert',
    'dashboard-gelöscht'));
