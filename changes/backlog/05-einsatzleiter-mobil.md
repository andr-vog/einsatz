# Feature: Mobilansicht für Einsatzleiter

Allgemeine Vorgaben: siehe `00-uebersicht.md`.

**Stand:** umgesetzt (05.12.2026), siehe „Stand der Umsetzung“.

## Ziel

Einsatzleiter sehen unterwegs auf Handy oder Tablet die Lagekarte und die laufenden Einsätze (nach `13`: die laufenden Rahmeneinsätze mit ihren offenen Einsätzen). Die Ansicht ist schlank, nur lesend, per Passkey geschützt und hinterlässt keine Daten auf dem Gerät.

## Rahmenbedingungen

- Eigener Pfadbereich `/m/...` für alle Seiten und Endpunkte, damit nur dieser über das Gateway freigegeben werden kann.
- Anmeldung nur per Passkey mit der Rolle „Einsatzleiter mobil“ (siehe `02`). Rolle, Passkey-Anmeldung, Einrichtungslink und eine Platzhalterseite legt `02` an; dieses Feature ersetzt die Platzhalterseite durch die Mobilansicht.

## Inhalt

- Liste der laufenden Einsätze; nach `13` die laufenden Rahmeneinsätze, darunter ihre offenen Einsätze.
- Pro Rahmeneinsatz: Lagekarte nur lesend mit Live-Updates (Einsatzstellen wie auf einem Ansichtslink nur als „E 3“, sofern nicht anders entschieden), die offenen Einsätze ohne ETB (Server-Funktion `listIncidents` aus `13` wiederverwenden), Kräfteübersicht als Summen (sobald `06` umgesetzt ist), Patienten- und Betroffenenzahlen (sobald `08` umgesetzt ist).
- Kein ETB, keine Personennamen, keine Verwaltung.
- Für Handybedienung optimiert (große Bedienelemente, gut lesbar bei Sonnenlicht).

## Datenhaltung

- Der Server liefert nur laufende Einsätze bzw. Daten der letzten 24 Stunden aus. Die Filterung erfolgt serverseitig.
- Alle Antworten mit `Cache-Control: no-store`. Kein Service Worker, kein `localStorage`, keine Offline-Daten.
- Sitzungsdauer maximal 12 Stunden, danach erneute Anmeldung per Passkey (in `02` bereits für die Rolle vorbereitet).

## Sicherheit

- Rate-Limiting auf Anmeldung und API.
- Jeder Endpunkt unter `/m/...` prüft Rolle und Sitzung serverseitig; kein Endpunkt außerhalb `/m/...` ist mit dieser Rolle erreichbar.

## Akzeptanzkriterien

- Ein Einsatz, der länger als 24 Stunden abgeschlossen ist, ist mobil nicht mehr abrufbar.
- Nach Ablauf der Sitzung ist ohne neue Anmeldung nichts mehr sichtbar, auch nicht über den Zurück-Knopf des Browsers.
- Tests für Rollenprüfung, 24-Stunden-Filter, Sitzungsablauf und `no-store`.

## Stand der Umsetzung

- **Seiten:** `/m` listet die laufenden Rahmeneinsätze (neueste zuerst) mit der Zahl ihrer offenen Einsätze, darunter die vor weniger als 24 Stunden abgeschlossenen; Rahmeneinsätze in Vorbereitung erscheinen nicht. `/m/<Rahmeneinsatz>` zeigt die Lagekarte nur lesend mit Live-Aktualisierung; unten der Name und große Knöpfe „Zur Übersicht“, „Einsätze (n)“ und „Kräfte“, die eine Liste von unten öffnen.
- **Einsätze:** je offenem Einsatz Nummer, Stichwort, Bezeichnung, Adresse, Abschnitt, zugewiesene Funkrufnamen und Eröffnungszeit; kein ETB, kein Melder, kein Urheber. Auf der Karte stehen Einsatzstellen wie auf einem Ansichtslink nur als „E 3“.
- **Kräfte:** Fahrzeuge je Status mit Statustext und Gesamtstärke der Besatzungen, daneben getrennt die Summe der Stärkemeldungen der Stellen mit ältester Meldung (nach 60 Minuten „veraltet“), wie in `06`.
- **Patienten:** statt der Zähler aus `08` die Zahl der Patientenprotokolle aus `20`, „in Versorgung“ (offen) und gesamt; nur Zahlen, kein Inhalt, kein Lesezugriff im Sinne des Lesezugriffs-Protokolls. Ohne eingerichtetes Patientenprotokoll entfällt die Zeile (Entscheidung Andreas, 05.12.2026).
- **Zugriff:** Seiten unter `/m` lassen nur Einsatzleiter mobil zu (andere Rollen gehen in die volle Anwendung, Unangemeldete zur Anmeldung); die Endpunkte unter `/m/<Rahmeneinsatz>/` (Live-Verbindung, Kacheln, Bild-Overlays, Adresssuche) antworten sonst mit 403. Die Prüfregel der Testdateien verlangt das für jede neue Seite und Route unter `src/app/m/`. Die volle Anwendung schickt Einsatzleiter mobil weiterhin auf `/m`.
- **Datenhaltung:** Die 24-Stunden-Grenze zieht der Server in der Abfrage. Alle Antworten unter `/m` tragen `Cache-Control: no-store` (über `next.config.ts` und je Route). Die Sitzung von Einsatzleiter mobil endet 12 Stunden nach der Anmeldung; die Seite lädt sich dann selbst neu und landet bei der Anmeldung, ebenso eine Seite, die der Browser aus dem Zurück-Cache holt. Die Live-Verbindung endet spätestens 30 Sekunden nach Ablauf der Sitzung oder wenn der Rahmeneinsatz aus der Mobilansicht fällt.
- **Limits:** Anmeldung per Passkey mit dem bestehenden Limit; Live-Verbindungen höchstens 10 je Sitzung, Kacheln mit Budget je Sitzung, Adresssuche mit dem Limit der login-freien Ansichten.
