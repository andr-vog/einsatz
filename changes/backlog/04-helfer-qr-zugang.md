# Feature: Helfer-Zugang per QR-Code

**Zurückgestellt.** Wird durch `24-persoenliche-zugaenge-einteilung.md` (persönliche Konten statt QR-Sitzung) abgelöst. Wird vorerst nicht umgesetzt; `08` und die Erweiterung der Helfer-Smartphones (geparkt, siehe `00-uebersicht.md`) warten darauf.

## Ziel

Einsatzkräfte, die nur einmalig oder gelegentlich dabei sind, sollen ohne eigenes Konto und ohne Passkey einen schlanken, zeitlich begrenzten Zugang zu einem Einsatz bekommen. Sie scannen einen QR-Code, geben ihren Namen ein und sehen eine Minimalansicht des Einsatzes.

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Vor der Umsetzung den bestehenden Ansichtslink (Token, QR-Erzeugung, Login-freier Zugriff) analysieren und dessen Muster wiederverwenden, wo es passt.

## Rahmenbedingungen

- Der Server im Netz ist datenführend. Einsätze und ihre QR-Codes können vorab vorbereitet werden, also bevor der Einsatz läuft.
- Die volle Anwendung (Verwaltung, ETB-Bearbeitung) ist nur über Tunnel/VPN erreichbar. Die Helfer-Ansicht muss unter einem eigenen, schmalen Pfad liegen, damit nur dieser später über das Gateway öffentlich freigegeben werden kann. Beispiel: `/h/...` für alle Helfer-Seiten und -Endpunkte.

## Ablauf

1. Ein angemeldeter Nutzer mit entsprechender Berechtigung (Führung oder Admin, Rollen siehe `02`) erzeugt pro Einsatz einen **Beitritts-Code**. Er wird als QR-Code und als Link angezeigt und lässt sich drucken bzw. im ELW auf einem Bildschirm zeigen.
2. Der Helfer scannt den QR-Code und landet auf der Beitrittsseite.
3. Er gibt Vor- und Nachnamen ein, optional seine Gliederung (Auswahl aus den aktiven Gliederungen der Stammdaten).
4. Er erhält eine **Helfer-Sitzung**, gebunden an genau diesen Einsatz.
5. Er sieht die Minimalansicht (siehe unten), bis die Sitzung endet.

## Regeln

### Beitritts-Code
- Pro Einsatz kann es mehrere Codes geben, jeder einzeln widerrufbar.
- Optionales Ablaufdatum und optional eine maximale Anzahl Beitritte.
- Optional eine kurze PIN (4 bis 6 Ziffern), die nur vor Ort mitgeteilt wird und beim Beitritt zusätzlich abgefragt wird.
- Ein Code gilt nur, solange der Einsatz nicht abgeschlossen ist. Vorbereitete Einsätze: Beitritt ist erst ab Einsatzbeginn möglich, oder ab einer konfigurierbaren Vorlaufzeit.

### Helfer-Sitzung
- Endet automatisch mit dem Abschluss des Einsatzes, spätestens aber 24 Stunden nach Beitritt.
- Im ELW jederzeit einzeln widerrufbar. Widerruf wirkt sofort, auch für laufende Live-Updates (SSE-Verbindung schließen).
- Keine Rechte außerhalb des eigenen Einsatzes, keine Schreibrechte auf ETB, Lagekarte oder Stärkemeldungen.
- Beitritt und Widerruf werden im technischen Einsatzprotokoll festgehalten (Name, Gliederung, Zeitpunkt), nicht im ETB.

### Übersicht im ELW
- Liste der Helfer-Sitzungen pro Einsatz: Name, Gliederung, Beitrittszeit, Status (aktiv, abgelaufen, widerrufen), Aktion „Widerrufen“.

## Minimalansicht für Helfer

- Einsatzname, Ort und Status.
- Lagekarte nur lesend. Welche Ebenen sichtbar sind, soll pro Einsatz einstellbar sein (Standard: Einsatzabschnitte und Stationen, keine Fahrzeugpositionen).
- Kein ETB, keine Personendaten anderer Helfer.

## Sicherheit

- Tokens für Codes und Sitzungen: kryptografisch zufällig, mindestens 128 Bit, in der Datenbank nur als Hash gespeichert.
- Sitzung als Cookie mit `HttpOnly`, `Secure`, `SameSite=Strict`, Pfad auf den Helfer-Bereich begrenzt.
- Alle Helfer-Antworten mit `Cache-Control: no-store`. Kein Service Worker, kein `localStorage`, keine Offline-Daten auf dem Gerät.
- Ablauf und Widerruf werden bei jedem Request serverseitig geprüft, nicht nur beim Beitritt.
- Rate-Limiting für Beitritt und PIN-Eingabe (z. B. 5 Fehlversuche, dann Sperre für einige Minuten pro Code und IP).
- Namenseingabe validieren (Länge, keine Steuerzeichen) und überall korrekt escapen.
- Datensparsamkeit: nur Name und Gliederung. Sitzungsdaten werden nach Ablauf gelöscht bzw. anonymisiert; die Einträge im technischen Einsatzprotokoll bleiben erhalten.

## Akzeptanzkriterien

- Ein Code kann für einen vorbereiteten Einsatz erzeugt, als QR angezeigt und widerrufen werden.
- Beitritt mit Name (und ggf. PIN) erzeugt eine Sitzung und einen Eintrag im technischen Einsatzprotokoll.
- Nach Einsatzabschluss, nach 24 Stunden oder nach Widerruf liefert jeder Helfer-Request einen Fehler und die Live-Verbindung wird beendet.
- Ein Helfer kann keine Daten eines anderen Einsatzes und keine Endpunkte außerhalb des Helfer-Bereichs abrufen.
- Abgelaufene oder widerrufene Codes führen zu einer verständlichen Meldung, nicht zu einem Absturz.
- Tests decken Ablauf, Widerruf, PIN-Sperre, Einsatz-Isolation und das `no-store`-Verhalten ab.
- `npm run check` läuft fehlerfrei durch.

## Nicht in diesem Schritt

- Vorbelegung der Namen aus dem HiOrg-Server.
- Mobilansicht für Einsatzleiter (siehe `05`).
- Traccar-Anbindung (siehe `01`).
