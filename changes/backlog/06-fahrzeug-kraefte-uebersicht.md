# Feature: Fahrzeug- und Kräfteübersicht mit Status

Allgemeine Vorgaben: siehe `00-uebersicht.md`.

## Ziel

Pro Einsatz ist jederzeit sichtbar, welche Fahrzeuge mit welcher Besatzung und welchem Status im Einsatz sind und wie viele Kräfte insgesamt verfügbar sind. Die bestehenden Stärkemeldungen pro Station bleiben erhalten und werden ergänzt.

## Vor der Umsetzung

- Bestehende Stärkemeldungen und deren Datenmodell analysieren; Summen und Verlauf sollen konsistent zur neuen Übersicht sein.

## Stammdaten

- Erledigt: Die Fahrzeugliste mit Gliederungen und Traccar-Gerät ist mit den Stammdaten umgesetzt (`/admin/stammdaten`). Das Einsetzen von Fahrzeugen beschreibt `12`, die Zuweisung an Einsätze `13`.

## Im Einsatz

- Fahrzeuge aus dem Pool des Rahmeneinsatzes einem Einsatz zuweisen (`13`), optional einem Abschnitt oder einer Station.
- Besatzung als Stärke im Format Führer/Unterführer/Helfer/Gesamt, optional mit Namen.
- Status nach FMS-Logik (1 bis 8 sowie Sonderstatus), per Klick änderbar. Jede Statusänderung steht mit Zeitstempel im ETB des Einsatzes, dem das Fahrzeug zugewiesen ist, und im technischen Protokoll des Rahmeneinsatzes; ein Fahrzeug im Pool nur im technischen Protokoll (`13`).
- Sobald `04` umgesetzt ist: Helfer aus dem QR-Zugang erscheinen als Einzelkräfte und können einem Fahrzeug oder Abschnitt zugeordnet werden.

## Übersicht

- Tabelle aller Fahrzeuge mit Status, Abschnitt, Besatzung, letzter Statusänderung; filterbar nach Status und Abschnitt.
- Summen: Fahrzeuge je Status, Kräfte gesamt als Stärkeformel.
- Live-Updates für alle Betrachter.
- Fahrzeugstatus auch am Kartensymbol erkennbar.

## Akzeptanzkriterien

- Statusänderungen sind sofort bei allen Betrachtern sichtbar und im ETB des Einsatzes bzw. im technischen Protokoll des Rahmeneinsatzes nachvollziehbar.
- Summen stimmen mit den Einzelwerten und den Stärkemeldungen überein.
- Ein Fahrzeug mit Traccar-Gerät erscheint ohne weitere Schritte auf der Karte.
- Tests für Statuswechsel, Summenberechnung und die Protokollierung in ETB und technischem Protokoll.
