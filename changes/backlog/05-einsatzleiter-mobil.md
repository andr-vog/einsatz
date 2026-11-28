# Feature: Mobilansicht für Einsatzleiter

Allgemeine Vorgaben: siehe `00-uebersicht.md`.

## Ziel

Einsatzleiter sehen unterwegs auf Handy oder Tablet die Lagekarte und die laufenden Einsätze. Die Ansicht ist schlank, nur lesend, per Passkey geschützt und hinterlässt keine Daten auf dem Gerät.

## Rahmenbedingungen

- Eigener Pfadbereich `/m/...` für alle Seiten und Endpunkte, damit nur dieser über das Gateway freigegeben werden kann.
- Anmeldung nur per Passkey mit der Rolle „Einsatzleiter mobil“ (siehe `02`).

## Inhalt

- Liste der laufenden Einsätze.
- Pro Einsatz: Lagekarte nur lesend mit Live-Updates, Kräfteübersicht als Summen (sobald `06` umgesetzt ist), Patienten- und Betroffenenzahlen (sobald `08` umgesetzt ist).
- Kein ETB, keine Personennamen, keine Verwaltung.
- Für Handybedienung optimiert (große Bedienelemente, gut lesbar bei Sonnenlicht).

## Datenhaltung

- Der Server liefert nur laufende Einsätze bzw. Daten der letzten 24 Stunden aus. Die Filterung erfolgt serverseitig.
- Alle Antworten mit `Cache-Control: no-store`. Kein Service Worker, kein `localStorage`, keine Offline-Daten.
- Sitzungsdauer maximal 12 Stunden, danach erneute Anmeldung per Passkey.

## Sicherheit

- Rate-Limiting auf Anmeldung und API.
- Jeder Endpunkt unter `/m/...` prüft Rolle und Sitzung serverseitig; kein Endpunkt außerhalb `/m/...` ist mit dieser Rolle erreichbar.

## Akzeptanzkriterien

- Ein Einsatz, der länger als 24 Stunden abgeschlossen ist, ist mobil nicht mehr abrufbar.
- Nach Ablauf der Sitzung ist ohne neue Anmeldung nichts mehr sichtbar, auch nicht über den Zurück-Knopf des Browsers.
- Tests für Rollenprüfung, 24-Stunden-Filter, Sitzungsablauf und `no-store`.
