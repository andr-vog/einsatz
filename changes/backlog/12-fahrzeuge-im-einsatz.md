# Feature: Fahrzeuge aus den Stammdaten im Einsatz

Allgemeine Vorgaben: siehe `00-uebersicht.md`.

## Ziel

Ein Fahrzeug aus der Fahrzeugliste (Stammdaten) lässt sich in einen Einsatz einsetzen und erscheint dort als Kartenzeichen, das sofort seinem Traccar-Gerät folgt. Mit `13` wird daraus der Fahrzeugpool des Rahmeneinsatzes; bis dahin entspricht der heutige Einsatz dem Rahmeneinsatz. Die Stammdaten bleiben dabei die Vorlage: Was im Einsatz gilt, wird beim Einsetzen übernommen.

## Vor der Umsetzung

- Stammdaten (`src/server/masterdata/`), Traccar-Zuordnung am Kartenzeichen (`src/server/traccar/traccar-assignments.ts`) und `vorbereitete-einheiten.md` lesen; dieses Feature löst das dort beschriebene Problem für Fahrzeuge.
- Abgrenzen gegen `06`: Status nach FMS, Besatzung und Übersicht gehören dorthin. Mit `06` sind bereits umgesetzt: Einsetzen und Herauslösen eines Fahrzeugs (Tabelle `frame_operation_vehicles`, früher `operation_vehicles`, ETB und technisches Protokoll) und die Verknüpfung mit einem vorhandenen oder neu angelegten Kartenzeichen. Offen bleibt hier vor allem die automatische Übernahme des Traccar-Geräts aus den Stammdaten.

## Anforderungen

### Einsetzen
- In der Lageansicht eine Liste der aktiven Fahrzeuge, die im Einsatz noch nicht eingesetzt sind. Einsetzen platziert ein Kartenzeichen mit dem Funkrufnamen als Bezeichnung und dem taktischen Zeichen des Fahrzeugs (ohne Zeichen in den Stammdaten ein Kartenzeichen ohne taktisches Zeichen, bei dem der Funkrufname als Kasten selbst auf der Position steht).
- Beim Einsetzen wird die Traccar-Verknüpfung des Fahrzeugs an das Kartenzeichen übernommen (bestehende Zuordnung am Kartenzeichen, `traccar-zugeordnet` im technischen Einsatzprotokoll). Eine bekannte Position bewegt das Kartenzeichen sofort dorthin, sonst wird es an der gewählten Stelle platziert.
- Ein Fahrzeug ist je Einsatz höchstens einmal eingesetzt; ein eingesetztes Fahrzeug verschwindet aus der Liste der noch nicht eingesetzten.
- Das Kartenzeichen merkt sich, aus welchem Fahrzeug es entstand (Verweis auf die Stammdaten), damit Übersicht und Statistik später darauf aufbauen können.
- Herauslösen eines Fahrzeugs aus dem Einsatz gibt es wieder für die Liste frei; das steht im ETB und im technischen Einsatzprotokoll. Löschen des Kartenzeichens löst nur die Verknüpfung zwischen Fahrzeug und Kartenzeichen; das Fahrzeug bleibt eingesetzt.

### Änderungen wirken nur auf künftige Einsätze
- Was beim Einsetzen übernommen wurde (Bezeichnung, Zeichen, Traccar-Gerät), bleibt im laufenden Einsatz, auch wenn die Fahrzeugliste danach geändert oder das Fahrzeug deaktiviert wird.
- Ein Hinweis in der Lageansicht zeigt, wenn die Stammdaten eines eingesetzten Fahrzeugs inzwischen abweichen; übernehmen lässt sich die Änderung nur bewusst und wird dann im technischen Einsatzprotokoll vermerkt.
- Abgeschlossene Einsätze bleiben unverändert.

### Optional: Einsatzvorbereitung durch Admins und Führung
- Admins und Führung (Rollen siehe `02`) wählen für einen vorbereiteten Einsatz vorab die Fahrzeuge aus, die eingesetzt werden sollen. Sie erscheinen im Einsatz oben in der Liste der noch nicht eingesetzten Fahrzeuge, sind aber noch nicht auf der Karte.

## Sicherheit

- Einsetzen und Herauslösen nur für Nutzer mit Bearbeitungsrecht im Einsatz (`02`).
- Die Traccar-Zuordnung prüft weiter serverseitig, dass ein Gerät je Einsatz nur an einem Kartenzeichen hängt.

## Akzeptanzkriterien

- Ein eingesetztes Fahrzeug mit Traccar-Gerät erscheint ohne weitere Schritte auf der Karte und bewegt sich live.
- Änderungen in der Fahrzeugliste ändern laufende Einsätze nicht; ein danach begonnener Einsatz übernimmt den neuen Stand.
- Ein Fahrzeug lässt sich je Einsatz nicht zweimal einsetzen.
- Tests für Übernahme, Unveränderlichkeit laufender Einsätze, Doppel-Einsetzen und Protokollierung.
