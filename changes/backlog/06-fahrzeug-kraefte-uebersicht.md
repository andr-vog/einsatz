# Feature: Fahrzeug- und Kräfteübersicht mit Status

Allgemeine Vorgaben: siehe `00-uebersicht.md`.

## Ziel

Pro Einsatz ist jederzeit sichtbar, welche Fahrzeuge mit welcher Besatzung und welchem Status im Einsatz sind und wie viele Kräfte insgesamt verfügbar sind. Die bestehenden Stärkemeldungen pro Station bleiben erhalten und werden ergänzt.

## Vor der Umsetzung

- Bestehende Stärkemeldungen und deren Datenmodell analysieren; Summen und Verlauf sollen konsistent zur neuen Übersicht sein.

## Stammdaten

- Umgesetzt als Stammdaten (`/admin/stammdaten`): Fahrzeuge mit Funkrufname, Typ, Gliederung, Standard-Besatzung, optional taktischem Zeichen und Traccar-Gerät; Gliederungen, auch für die Auswahl im Helfer-Zugang (`04`).
- Das Einsetzen von Fahrzeugen in einen Einsatz beschreibt `12`.

## Im Einsatz

- Fahrzeuge dem Einsatz zuordnen und optional einem Einsatzabschnitt oder einer Station.
- Besatzung als Stärke im Format Führer/Unterführer/Helfer/Gesamt, optional mit Namen.
- Status nach FMS-Logik (1 bis 8 sowie Sonderstatus), per Klick änderbar. Jede Statusänderung erzeugt einen ETB-Eintrag mit Zeitstempel.
- Helfer aus dem QR-Zugang (`04`) erscheinen als Einzelkräfte und können einem Fahrzeug oder Abschnitt zugeordnet werden.

## Übersicht

- Tabelle aller Fahrzeuge mit Status, Abschnitt, Besatzung, letzter Statusänderung; filterbar nach Status und Abschnitt.
- Summen: Fahrzeuge je Status, Kräfte gesamt als Stärkeformel.
- Live-Updates für alle Betrachter.
- Fahrzeugstatus auch am Kartensymbol erkennbar.

## Akzeptanzkriterien

- Statusänderungen sind sofort bei allen Betrachtern sichtbar und im ETB nachvollziehbar.
- Summen stimmen mit den Einzelwerten und den Stärkemeldungen überein.
- Ein Fahrzeug mit Traccar-Gerät erscheint ohne weitere Schritte auf der Karte.
- Tests für Statuswechsel, Summenberechnung und ETB-Protokollierung.
