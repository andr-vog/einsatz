# Backlog: Fork für DRK Einsatzeinheit / LM Führung

Ziel ist ein betriebssicherer Fork als Ersatz für EDP im Bereich Einsatztagebuch, Lagekarte und Kräfteübersicht. Schnittstellen zu Fremdsystemen außer Traccar sind bewusst nicht Teil dieses Backlogs.

## Reihenfolge

| Nr. | Feature | Abhängig von |
|---|---|---|
| 01 | Traccar-Anbindung | – |
| 02 | Rollenmodell, 2FA und Passkeys | – |
| 03 | Freigabe-Links mit Ablauf und Widerruf | 02 |
| 04 | Helfer-Zugang per QR-Code | 02 |
| 05 | Mobilansicht für Einsatzleiter | 02 |
| 06 | Fahrzeug- und Kräfteübersicht mit Status | 01, 02 |
| 07 | Fotos im ETB | 02 |
| 08 | Patienten- und Betroffenenzähler | 04 |
| 09 | Kartenoverlay aus Kachel-Export (Drohnen-Orthofotos) | – |
| 10 | Betrieb und Härtung | parallel, spätestens vor Produktivbetrieb |
| 11 | Einsatzabschluss mit PDF/A-Archiv und Versand | 02 |
| 12 | Fahrzeuge aus den Stammdaten im Einsatz | 01, Stammdaten |

## Zielarchitektur

- Der Server im Netz ist datenführend. Einsätze, QR-Codes und Freigaben werden dort vorbereitet.
- Die volle Anwendung (Verwaltung, ETB-Bearbeitung, Lagekarte bearbeiten) ist nur über Tunnel/VPN erreichbar, z. B. vom ELW aus.
- Öffentlich erreichbar sind später nur zwei schmale Bereiche über das Gateway: die Helfer-Ansicht (`/h/...`) und die Einsatzleiter-Mobilansicht (`/m/...`). Alles, was dort liegt, muss für sich allein abgesichert sein.

## Allgemeine Vorgaben für jedes Feature

- Vor der Umsetzung `README.md` und `UBIQUITOUS_LANGUAGE.md` lesen und deren Fachbegriffe verwenden. Neue Fachbegriffe dort ergänzen.
- Erst einen kurzen Umsetzungsplan vorlegen (betroffene Dateien, Migrationen, Routen), dann implementieren.
- Bestehende Muster im Code wiederverwenden (Datenbankzugriff, Live-Updates per SSE, Formulare, Tests), statt parallele Lösungen einzuführen.
- Jede Änderung am Datenmodell als Migration; bestehende Daten dürfen nicht verloren gehen.
- ETB-Einträge werden nie still überschrieben oder gelöscht.
- Das ETB ist ausschließlich fachliche Einsatzdokumentation. Fachliche Ereignisse (z. B. Fahrzeugstatus-Wechsel) erzeugen einen ETB-Eintrag.
- Technische Ereignisse mit Einsatzbezug (Traccar-Zuordnungen, Gerätelinks an/aus, Freigabe-Links, Helfer-Beitritte und -Widerrufe) gehen ins **technische Einsatzprotokoll**: pro Einsatz einsehbar, nicht änderbar. Technische Ereignisse ohne Einsatzbezug (z. B. Anmeldungen) gehen ins **Systemprotokoll** (`02`).
- Tests für jede neue Regel, besonders für Berechtigungen, Ablaufzeiten und Isolation zwischen Einsätzen.
- `npm run check` muss fehlerfrei durchlaufen, bevor ein Feature als fertig gilt.
- Neue Abhängigkeiten nur, wenn nötig; aktiv gepflegte Pakete bevorzugen.

## Stil

- Code, Kommentare und Commit-Vorschläge im Stil des bestehenden Projekts.
- Kommentare sparsam: nur, wo das Warum nicht aus dem Code hervorgeht.
- Keine Platzhalter, keine auskommentierten Alternativen, keine Hinweise darauf, wie der Code entstanden ist.
