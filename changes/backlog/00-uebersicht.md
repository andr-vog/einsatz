# Backlog: Fork für DRK Einsatzeinheit / LM Führung

Ziel ist ein betriebssicherer Fork als Ersatz für EDP im Bereich Einsatztagebuch, Lagekarte und Kräfteübersicht. Schnittstellen zu Fremdsystemen außer Traccar sind bewusst nicht Teil dieses Backlogs. Ausnahmen, nur auf Knopfdruck: die Adresssuche (Photon) und What3Words (`14`).

## Reihenfolge

| Nr. | Feature | Abhängig von |
|---|---|---|
| 01 | Traccar-Anbindung | – |
| 02 | Rollenmodell, 2FA und Passkeys | – |
| 03 | Freigabe-Links mit Ablauf und Widerruf | 02 |
| 04 | Helfer-Zugang per QR-Code (zurückgestellt) | 02 |
| 05 | Mobilansicht für Einsatzleiter | 02 |
| 06 | Fahrzeug- und Kräfteübersicht mit Status | 01, 02 |
| 07 | Fotos im ETB | 02 |
| 08 | Patienten- und Betroffenenzähler | 04 (zurückgestellt) |
| 09 | Kartenoverlay aus Kachel-Export (Drohnen-Orthofotos) | – |
| 10 | Betrieb und Härtung | parallel, spätestens vor Produktivbetrieb |
| 11 | Einsatzabschluss mit PDF/A-Archiv und Versand | 02 |
| 12 | Fahrzeuge aus den Stammdaten im Einsatz | 01, Stammdaten |
| 13 | Rahmeneinsatz, Abschnitte und Einsätze | 12 |
| 14 | Koordinaten und What3Words | 13 |
| 15 | Dienstvorbereitung | 13 |
| 16 | Einzeleinsatz | 13, 15 |
| 17 | Mehrfensterbetrieb im ELW | 13 |
| 18 | Hauptfenster als Raster | 17 |
| 19 | Bereitstellungsraum | 13, 18 |
| 20 | Patientenprotokoll | 19 (Raumkonto als Muster) |
| 21 | Offline-Modus im ELW | 13, 17 |
| 22 | UHS-Modul mit Bereichen | 19, 20 |
| 23 | Dashboard für den ELW | 17, 18, 22 |
| 24 | Persönliche Zugänge und Einteilung (löst 04 ab; die Rollen Mitarbeit und Einsatzleiter mobil gibt es seit Migration 092 nicht mehr) | 02, 19, 20, 22 |
| 25 | Dunkles Design | 17, 21, 22, 23 |
| 26 | Passwort selbst zurücksetzen | 02, 11, 24 |
| 27 | Stabilisierungsphase (bis zur Freigabe keine neuen Funktionen) | 11, 15, 20, 21, 24 |

**Stand (19.12.2026):** Umgesetzt sind 01 bis 03, 05, 06 und 10 bis 26 (bei 23 Etappe 1 und 2; Etappe 3 entfällt; bei 25 fehlt der Umschalter auf `/view`); 27 läuft, bis zur Vollübung kommen keine neuen Funktionen, dazu „Bereiche auf der Karte“ und das ETB als PDF (`etb-exportieren.md`). Noch offen: 04 und 08 (zurückgestellt), 07 Fotos im ETB, 09 Kachel-Overlay, aus 12 die automatische Übernahme des Traccar-Geräts, aus 10 Teile von Betrieb und Netz (Proxy und Tunnel stehen als Anleitung im Testserver-Dokument, nicht im Repository), aus 20 die Punkte unter „Später“ und die Rechtsfragen beim Datenschutzbeauftragten. Ohne Nummer offen: `uploads-in-postgres.md`, `vordefinierte-karten-ebenen.md`, `vorbereitete-einheiten.md`, `reihenfolge-der-kartenzeichen-liste.md`.

## Zielarchitektur

- Der Server im Netz ist datenführend. Einsätze, QR-Codes und Freigaben werden dort vorbereitet.
- Die volle Anwendung (Verwaltung, ETB-Bearbeitung, Lagekarte bearbeiten) ist nur über Tunnel/VPN erreichbar, z. B. vom ELW aus.
- Öffentlich erreichbar sind später nur zwei schmale Bereiche über das Gateway: die Helfer-Ansicht „Mein Dienst“ (`/h/...`) und die Mobilansicht (`/m/...`). Alles, was dort liegt, muss für sich allein abgesichert sein.
- Damit Passkeys über Tunnel- und Gateway-Domain funktionieren, sind Relying-Party-ID und erlaubte Origins per Umgebungsvariable konfigurierbar (siehe `02`).

## Allgemeine Vorgaben für jedes Feature

- Vor der Umsetzung `README.md` und `UBIQUITOUS_LANGUAGE.md` lesen und deren Fachbegriffe verwenden. Neue Fachbegriffe dort ergänzen.
- Erst einen kurzen Umsetzungsplan vorlegen (betroffene Dateien, Migrationen, Routen), dann implementieren.
- Bestehende Muster im Code wiederverwenden (Datenbankzugriff, Live-Updates per SSE, Formulare, Tests), statt parallele Lösungen einzuführen.
- Jede Änderung am Datenmodell als Migration; bestehende Daten dürfen nicht verloren gehen.
- ETB-Einträge werden nie still überschrieben oder gelöscht.
- Das ETB ist ausschließlich fachliche Einsatzdokumentation. Fachliche Ereignisse (z. B. Fahrzeugstatus-Wechsel) erzeugen einen ETB-Eintrag.
- Technische Ereignisse mit Einsatzbezug (Traccar-Zuordnungen, Freigabe-Links, Helfer-Beitritte und -Widerrufe) gehen ins **technische Einsatzprotokoll**: pro Einsatz einsehbar, nicht änderbar. Technische Ereignisse ohne Einsatzbezug (z. B. Anmeldungen, Änderungen an Stammdaten) gehen ins **Systemprotokoll**.
- Das technische Einsatzprotokoll enthält keine einzelnen Positionsmeldungen, nur Ereignisse wie „Tracker veraltet“ und „wieder live“.
- Ortung läuft ausschließlich über Traccar; Handys bei Bedarf über die Traccar-Client-App. Den Gerätelink gibt es nicht mehr.
- Tests für jede neue Regel, besonders für Berechtigungen, Ablaufzeiten und Isolation zwischen Einsätzen.
- `npm run check` muss fehlerfrei durchlaufen, bevor ein Feature als fertig gilt.
- Neue Abhängigkeiten nur, wenn nötig; aktiv gepflegte Pakete bevorzugen.

Aus „Geparkt“ übernommen: Der **Live-Status-Punkt am Funkrufnamen** (grün = Position jünger als 3 Minuten, rot = veraltet, grau = kein Tracker bzw. manuell verortet) kommt mit `06`.

## Geparkt

Ideen ohne Spezifikation und ohne Termin; bei Bedarf als eigene Spezifikation aufnehmen.

- **Fahrzeugbewegungen speichern**: eigene Speicherung der Positionen je Fahrzeug, mit optionaler Positionsübersicht und Karte pro Fahrzeug im Einsatzbericht. Das technische Protokoll bleibt davon frei von einzelnen Positionsmeldungen.
- **Adresssuche bevorzugt Treffer mit Hausnummer**: Enthält die Suche eine Hausnummer, rücken Treffer mit genau dieser Hausnummer vor Straßen, Geschäfte und andere Orte in derselben Straße (beobachtet bei „Auf Karte suchen“: Photon lieferte für „Mönckebergstraße 7“ zuerst ein Geschäft in der Straße).
- **Helfer-Smartphones erweitern**: weitere Funktionen für Helfer auf dem Smartphone, aufbauend auf `04`, sobald dieses wieder aufgenommen wird.

## Stil

- Code, Kommentare und Commit-Vorschläge im Stil des bestehenden Projekts.
- Kommentare sparsam: nur, wo das Warum nicht aus dem Code hervorgeht.
- Keine Platzhalter, keine auskommentierten Alternativen, keine Hinweise darauf, wie der Code entstanden ist.
