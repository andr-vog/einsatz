-- Standardausschnitt der Organisation: der Kartenausschnitt ({lat, lng, zoom}),
-- den neue Rahmeneinsätze als ihren Standardausschnitt übernehmen und der gilt,
-- wo ein Rahmeneinsatz keinen hat. Ohne gesetzten Wert gilt der feste
-- Fallback im Code (FALLBACK_VIEW).
ALTER TABLE app_settings ADD COLUMN default_view jsonb;
