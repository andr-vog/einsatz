-- Notiz je Rahmeneinsatz für das Dashboard (Spezifikation 23, Etappe 2):
-- Freitext wie Funkkanäle oder ein Lagehinweis, den Admin und Führung
-- ändern. Eine Zeile je Rahmeneinsatz; jede Änderung steht mit dem neuen
-- Text im technischen Einsatzprotokoll. Ein abgeschlossener Rahmeneinsatz
-- nimmt keine Änderung mehr an; mit einer gelöschten Übung geht sie mit.

CREATE TABLE frame_operation_notes (
  frame_operation_id uuid PRIMARY KEY REFERENCES frame_operations (id) ON DELETE CASCADE,
  text               text NOT NULL CHECK (length(text) <= 2000),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  updated_by         text NOT NULL
);

CREATE TRIGGER frame_operation_notes_closed_guard
  BEFORE INSERT OR UPDATE ON frame_operation_notes
  FOR EACH ROW EXECUTE FUNCTION refuse_closed_frame_operation();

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
    'notiz-geändert'));
