-- Einteilung (Spezifikation 24, Etappe 2): Wer in einem Rahmeneinsatz wo
-- und in welcher Funktion eingesetzt ist. Je Person höchstens eine offene
-- Einteilung je Rahmeneinsatz; ein Wechsel beendet die alte und beginnt eine
-- neue (nur anhängen, nichts wird überschrieben).
--
-- Stellen: Führung, ein eingesetztes Fahrzeug (auch Trupp) oder eine Stelle
-- (UHS oder Bereitstellungsraum) des Rahmeneinsatzes. Welche Funktion zu
-- welcher Stelle passt, prüft die Anwendung.
CREATE TABLE assignments (
  id                         uuid PRIMARY KEY,
  frame_operation_id         uuid NOT NULL REFERENCES frame_operations (id) ON DELETE CASCADE,
  user_id                    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  place                      text NOT NULL CHECK (place IN ('fuehrung', 'fahrzeug', 'stelle')),
  frame_operation_vehicle_id uuid,
  station_id                 uuid REFERENCES stations (id) ON DELETE CASCADE,
  function                   text NOT NULL CHECK (function IN (
    'einsatzleitung', 'fuehrungsassistenz', 'fahrzeugfuehrer', 'helfer',
    'uhs-leitung', 'uhs-helfer', 'raumleitung')),
  strength                   text NOT NULL CHECK (strength IN ('F', 'UF', 'E')),
  started_at                 timestamptz NOT NULL DEFAULT clock_timestamp(),
  started_by                 text NOT NULL,
  ended_at                   timestamptz,
  ended_by                   text,
  FOREIGN KEY (frame_operation_vehicle_id, frame_operation_id)
    REFERENCES frame_operation_vehicles (id, frame_operation_id) ON DELETE CASCADE,
  CHECK ((ended_at IS NULL) = (ended_by IS NULL)),
  CHECK ((place = 'fahrzeug') = (frame_operation_vehicle_id IS NOT NULL)),
  CHECK ((place = 'stelle') = (station_id IS NOT NULL))
);
CREATE UNIQUE INDEX assignments_open_idx
  ON assignments (frame_operation_id, user_id) WHERE ended_at IS NULL;
CREATE INDEX assignments_vehicle_idx
  ON assignments (frame_operation_vehicle_id) WHERE frame_operation_vehicle_id IS NOT NULL;
CREATE INDEX assignments_user_idx ON assignments (user_id);

-- Die Besatzung eines Fahrzeugs folgt seiner Einteilung, bis jemand sie von
-- Hand überschreibt („von Hand“); „aus Einteilung übernehmen“ hebt das auf.
ALTER TABLE frame_operation_vehicles
  ADD COLUMN crew_by_hand boolean NOT NULL DEFAULT false;

-- Trupps sind Fahrzeuge der Art „Sanitätstrupp“ (Stammdaten).
INSERT INTO vehicle_types (id, name)
SELECT gen_random_uuid(), 'Sanitätstrupp'
 WHERE NOT EXISTS (SELECT 1 FROM vehicle_types WHERE lower(name) = 'sanitätstrupp');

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
    'ansichtslink-widerrufen',
    'uhs-code-erzeugt',
    'helfercode-erzeugt',
    'patientengerät-angemeldet',
    'patientengerät-abgemeldet',
    'patientenprotokoll-angelegt',
    'patientenprotokoll-übergeben',
    'patientenprotokoll-abgeschlossen',
    'patientenprotokolle-abgelegt',
    'patientenablage-fehlgeschlagen',
    'patientenprotokolle-gelöscht',
    'patientenprotokoll-konfiguriert',
    'als-übung-gekennzeichnet',
    'archiv-versendet',
    'archiv-versand-fehlgeschlagen',
    'uhs-bereich-angelegt',
    'uhs-bereich-geändert',
    'uhs-bereich-stillgelegt',
    'notiz-geändert',
    'registrierungscode-erzeugt',
    'registrierungscode-widerrufen',
    'helfer-registriert',
    'helfer-anwesend',
    'registrierung-bestätigt',
    'registrierung-abgelehnt',
    'helfer-eingeteilt',
    'einteilung-beendet',
    'anwesenheit-beendet',
    'besatzung-aus-einteilung'));
