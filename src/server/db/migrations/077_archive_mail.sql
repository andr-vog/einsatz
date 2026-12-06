-- Versand des Archivs per E-Mail (Spezifikation 11). Der SMTP-Zugang ist wie
-- die anderen Dienst-Schlüssel im Admin pflegbar (verschlüsselt, Umgebung hat
-- Vorrang).
ALTER TABLE service_keys DROP CONSTRAINT service_keys_name_check;
ALTER TABLE service_keys ADD CONSTRAINT service_keys_name_check CHECK (name IN (
  'W3W_API_KEY',
  'TRACCAR_URL',
  'TRACCAR_TOKEN',
  'TRACCAR_USER',
  'TRACCAR_PASSWORD',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASSWORD',
  'SMTP_FROM'));

-- Die Adressen, an die schon ein Archiv ging: Vorschläge im Versand-Dialog,
-- die des letzten Versands sind vorbelegt. Was wann an wen ging, steht im
-- technischen Einsatzprotokoll des Rahmeneinsatzes.
CREATE TABLE archive_mail_recipients (
  address      text PRIMARY KEY CHECK (address = lower(address)),
  last_sent_at timestamptz NOT NULL DEFAULT now(),
  last_mailing integer NOT NULL
);

CREATE SEQUENCE archive_mailings;

-- Jeder Versand steht im technischen Einsatzprotokoll, der gescheiterte auch.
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
    'archiv-versand-fehlgeschlagen'));
