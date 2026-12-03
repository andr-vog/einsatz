-- Ansichtslinks (Spezifikation 03): Ablauf, Widerruf und Urheber; das Token
-- liegt nur noch als SHA-256 vor. Bestehende Links behalten ihre URL und
-- gelten noch 7 Tage (höchstens, wie neue).
ALTER TABLE view_links
  ADD COLUMN token_hash text,
  ADD COLUMN expires_at timestamptz,
  ADD COLUMN created_by text,
  ADD COLUMN revoked_at timestamptz,
  ADD COLUMN revoked_by text;

UPDATE view_links
   SET token_hash = encode(sha256(convert_to(token, 'UTF8')), 'hex'),
       expires_at = now() + interval '7 days';

ALTER TABLE view_links
  ALTER COLUMN token_hash SET NOT NULL,
  ALTER COLUMN expires_at SET NOT NULL,
  DROP COLUMN token;

CREATE UNIQUE INDEX view_links_token_hash_idx ON view_links (token_hash);

-- Widerrufen statt löschen: Gelöscht wird ein Ansichtslink nur mit seinem
-- Rahmeneinsatz (Kaskade).
CREATE FUNCTION view_links_undeletable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND NOT EXISTS (SELECT 1 FROM frame_operations WHERE id = OLD.frame_operation_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Ansichtslinks lassen sich nicht löschen, nur widerrufen.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER view_links_undeletable
  BEFORE DELETE ON view_links
  FOR EACH ROW EXECUTE FUNCTION view_links_undeletable();

CREATE TRIGGER view_links_no_truncate
  BEFORE TRUNCATE ON view_links
  FOR EACH STATEMENT EXECUTE FUNCTION view_links_undeletable();

ALTER TABLE frame_operation_log DROP CONSTRAINT frame_operation_log_kind_check;
ALTER TABLE frame_operation_log ADD CONSTRAINT frame_operation_log_kind_check
  CHECK (kind IN (
    'gerätelinks-eingeschaltet',
    'gerätelinks-ausgeschaltet',
    'traccar-zugeordnet',
    'traccar-gelöst',
    'traccar-veraltet',
    'traccar-live',
    'mitarbeit-zugewiesen',
    'mitarbeit-entzogen',
    'fahrzeug-eingesetzt',
    'fahrzeug-herausgelöst',
    'fahrzeugstatus',
    'sprechwunsch',
    'sprechwunsch-quittiert',
    'besatzung-geändert',
    'fahrzeug-verknüpft',
    'fahrzeug-verknüpfung-gelöst',
    'einsatz-eröffnet',
    'einsatz-geändert',
    'einsatz-abgeschlossen',
    'einsatz-wieder-geöffnet',
    'fahrzeug-zugewiesen',
    'fahrzeug-zurück-im-pool',
    'abschnitt-angelegt',
    'abschnitt-umbenannt',
    'dienst-vorbereitet',
    'dienst-eröffnet',
    'dienst-nicht-durchgeführt',
    'stelle-angelegt',
    'stelle-umbenannt',
    'geplanter-beginn-geändert',
    'zum-rahmeneinsatz-erweitert',
    'archiv-erzeugt',
    'archiv-fehlgeschlagen',
    'fahrzeug-angenommen',
    'fahrzeug-abgegangen',
    'stelle-verknüpft',
    'stelle-verknüpfung-gelöst',
    'raumcode-erzeugt',
    'raumgerät-angemeldet',
    'raumgeräte-abgemeldet',
    'ansichtslink-erzeugt',
    'ansichtslink-widerrufen'));
