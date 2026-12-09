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

## Umsetzung vor `13`

Entscheidungen für die erste Umsetzung (Branch `feature/fahrzeuguebersicht`), solange der heutige Einsatz dem künftigen Rahmeneinsatz entspricht:

- **Einsetzen:** Führung und Admin setzen aktive Fahrzeuge der Stammdaten in den Einsatz ein (Tabelle `frame_operation_vehicles`, früher `operation_vehicles`); Funkrufname, Typ und Gliederung werden als Momentaufnahme übernommen, die Besatzung mit der Standardbesatzung vorbelegt. Ein Fahrzeug ist je Einsatz höchstens einmal eingesetzt; ist es schon in einem anderen offenen Einsatz eingesetzt, zeigt der Einsetzen-Dialog „eingesetzt in …“ und bietet es in einem laufenden Rahmeneinsatz nicht an: Ein Fahrzeug ist nur in einem laufenden Rahmeneinsatz zugleich eingesetzt, erst dort herauslösen (Migrationen 095, 096). Vorbereiten geht; beim „Dienst eröffnen“ fällt die Entscheidung, ob es übernommen wird. Herauslösen beendet den Eintrag, gelöscht wird nichts. Einsetzen und Herauslösen stehen im ETB („RK 83/1 eingesetzt“ bzw. „herausgelöst“) und im technischen Protokoll. Die automatische Übernahme des Traccar-Geräts aus den Stammdaten gehört zu `12` und folgt später.
- **Kartenzeichen:** Ein eingesetztes Fahrzeug lässt sich mit einem vorhandenen Kartenzeichen verknüpfen, oder es wird eines mit Funkrufname und Zeichen aus den Stammdaten angelegt, in der Mitte des Kartenausschnitts oder, liegt dort schon eines, auf dem nächsten freien Platz daneben. Löschen des Kartenzeichens löst nur die Verknüpfung; das Fahrzeug bleibt eingesetzt.
- **Status:** FMS-Zustände 1, 2, 3, 4, 6, 7 und 8, per Klick änderbar; beim Einsetzen startet ein Fahrzeug mit 2. Status 5 (Sprechwunsch) und 0 (priorisierter Sprechwunsch) sind nur ein Hinweis am Fahrzeug, der den Zustand nicht ersetzt und sich quittieren lässt. Buchstaben-Status gibt es vorerst nicht. Statuswechsel, Sprechwunsch und Quittung stehen im ETB des Einsatzes und im technischen Protokoll; Status ändern darf auch Mitarbeit.
- **Besatzung:** Stärke F/UF/E/G (geschrieben „0/1/3/4“, in der Oberfläche mit unterstrichener Gesamtstärke). Ändern darf auch Mitarbeit; jede Änderung steht im ETB und im technischen Protokoll. Namen der Besatzung folgen später.
- **Summen:** Fahrzeuge je Status als kompakte Kacheln (farbige Status-Ziffer und Anzahl, Status ohne Fahrzeuge ausgeblendet, der Statustext als Tooltip), dazu einmal Zahl und Gesamtstärke aller eingesetzten Fahrzeuge („Fahrzeuge: 2 (0/1/4/5)“); die Stellen daneben nur, wenn welche gemeldet sind. Die Summen der Fahrzeuge und die der Stärkemeldungen (Stellen) stehen getrennt nebeneinander; eine gemeinsame Gesamtsumme gibt es nicht, damit niemand doppelt zählt. „Gesamtstärke melden“ bleibt bei den Stellen.
- **Am Kartenzeichen:** Der Live-Punkt am Funkrufnamen (grün: Traccar-Position jünger als 3 Minuten, rot: veraltet, grau: kein Tracker bzw. manuell verortet) gilt für alle Kartenzeichen mit Bezeichnung; ein verknüpftes Fahrzeug zeigt zusätzlich seinen Status. Punkt, Funkrufname und Status stehen in einem kompakten weißen Kasten mittig unter dem taktischen Zeichen; ein Kartenzeichen ohne taktisches Zeichen ist der Kasten selbst. Beides auch auf der nur lesenden Karte (Ansichtslinks).

### Nach `13`

- Der Pool des Rahmeneinsatzes sind seine eingesetzten Fahrzeuge; der Status liegt am Pool-Eintrag und bleibt im Rahmeneinsatz sichtbar, auch während das Fahrzeug einem Einsatz zugewiesen ist. Die Zuweisung an einen Einsatz kommt als eigene Spalte hinzu.
- Wohin ein Statuswechsel im ETB geht, entscheidet eine einzige Stelle im Code (`statusJournalTarget`): seit `13` (Schritt 2) das ETB des Einsatzes, dem das Fahrzeug zugewiesen ist, für ein Fahrzeug im Pool kein ETB; vorher war es das ETB des Rahmeneinsatzes. Ins technische Protokoll des Rahmeneinsatzes geht jeder Statuswechsel. Einträge, die vorher im heutigen ETB standen, bleiben dort.
- Einsetzen und Herauslösen in den bzw. aus dem Pool bleiben im ETB und im technischen Protokoll des Rahmeneinsatzes, ebenso Änderungen der Besatzung; die Zuweisung an einen Einsatz und die Rückkehr in den Pool sind rein technisch (`13`).

## Akzeptanzkriterien

- Statusänderungen sind sofort bei allen Betrachtern sichtbar und im ETB des Einsatzes bzw. im technischen Protokoll des Rahmeneinsatzes nachvollziehbar.
- Summen stimmen mit den Einzelwerten und den Stärkemeldungen überein.
- Ein Fahrzeug mit Traccar-Gerät erscheint ohne weitere Schritte auf der Karte.
- Tests für Statuswechsel, Summenberechnung und die Protokollierung in ETB und technischem Protokoll.
