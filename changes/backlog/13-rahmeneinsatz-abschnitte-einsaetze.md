# Feature: Rahmeneinsatz, Abschnitte und Einsätze

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Begriffe: siehe `UBIQUITOUS_LANGUAGE.md` (Rahmeneinsatz, Abschnitt, Einsatz).

## Ziel

Eine Lage wird in drei Ebenen geführt: Der **Rahmeneinsatz** (z. B. ein Marathon-Sanitätsdienst) führt ETB, Lagekarte und Fahrzeugpool. Darunter gibt es optional **Abschnitte**. Die kleinste Ebene ist der **Einsatz**, z. B. ein verletzter Läufer an Kilometer 23. Fahrzeuge aus dem Pool werden Einsätzen zugewiesen und kehren nach deren Abschluss von selbst in den Pool zurück.

## Vor der Umsetzung

- Bis zur Umsetzung entspricht der heutige „Einsatz“ im Code (`operations`, `/operations/[id]`) dem künftigen Rahmeneinsatz.
- Stammdaten (Fahrzeugliste) und `12` lesen: Der Fahrzeugpool eines Rahmeneinsatzes besteht aus eingesetzten Fahrzeugen der Fahrzeugliste.
- `06` lesen: Status nach FMS und Übersicht bauen auf diesem Feature auf.

## Entscheidung: Umbenennung

- Der heutige Einsatz wird zum **Rahmeneinsatz** umbenannt: Tabellen, Routen, Bezeichner, Oberflächentexte und `UBIQUITOUS_LANGUAGE.md`. Alle bestehenden Daten (ETB, Lagekarte, Stärke, technisches Protokoll, Ansichtslinks) gehören danach zum Rahmeneinsatz; die Migration verliert nichts.
- Darunter entsteht die neue Ebene **Einsatz** mit eigener Tabelle. Bestehende Lagen haben nach der Migration keine Einsätze.
- Vor der Umsetzung im Plan festlegen, wie Tabellen, Routen und Bezeichner heißen und ob alte Routen (`/operations/[id]`) weiterleiten.

## Anforderungen

### Ebenen
- Ein Rahmeneinsatz hat beliebig viele Abschnitte (optional) und Einsätze. Ein Einsatz gehört zum Rahmeneinsatz und optional zu einem seiner Abschnitte.
- ETB, Lagekarte, Fahrzeugpool und technisches Protokoll gibt es nur auf Ebene des Rahmeneinsatzes.
- Ein Einsatz hat einen Ort (Kartenzeichen oder Adresse), eine kurze Bezeichnung (z. B. „Verletzter Läufer km 23“), eine Eröffnungs- und eine Abschlusszeit.
- Ein Einsatz kann eigene Freitext-Einträge haben (sein ETB), muss aber nicht. Ein eigenes technisches Protokoll hat er nicht.
- Weder Rahmeneinsatz noch Einsatz noch Abschnitt sind löschbar (wie heute der Einsatz).
- Die Zuweisung von Mitarbeit (`02`) hängt am Rahmeneinsatz und gilt für ihn samt seinen Abschnitten und Einsätzen; die Migration übernimmt die bestehenden Zuweisungen des heutigen Einsatzes.

### Fahrzeuge
- Fahrzeuge aus dem Pool des Rahmeneinsatzes werden einem Einsatz zugewiesen; ein Fahrzeug ist höchstens einem offenen Einsatz zugewiesen.
- Mit dem Abschluss des Einsatzes kehren seine Fahrzeuge automatisch in den Pool zurück.
- Der Status eines Fahrzeugs (FMS, siehe `06`) bleibt im Rahmeneinsatz sichtbar, auch während es einem Einsatz zugewiesen ist.

### Dokumentation
- Das ETB des Rahmeneinsatzes erhält zu jedem Einsatz nur dessen Eröffnung und Abschluss.
- Statuswechsel eines Fahrzeugs stehen im ETB des Einsatzes, dem es zugewiesen ist, und im technischen Protokoll des Rahmeneinsatzes. Ein Fahrzeug im Pool (keinem Einsatz zugewiesen) hat für Statuswechsel nur das technische Protokoll des Rahmeneinsatzes.
- Zuweisen und Rückkehr in den Pool stehen nur im technischen Protokoll des Rahmeneinsatzes, nicht im ETB. Einsetzen in den Pool und Herauslösen daraus (`06`) stehen dagegen im ETB und im technischen Protokoll des Rahmeneinsatzes.
- Wohin ein Statuswechsel im ETB geht, entscheidet seit `06` eine einzige Stelle (`statusJournalTarget`); mit diesem Feature liefert sie das ETB des zugewiesenen Einsatzes bzw. für ein Fahrzeug im Pool keines. Statuswechsel, die vorher im ETB des heutigen Einsatzes standen, bleiben dort.
- Das technische Protokoll enthält keine einzelnen Positionsmeldungen, nur Ereignisse wie „Tracker veraltet“ und „wieder live“.

### Ansicht
- Im Rahmeneinsatz eine Liste der offenen Einsätze mit zugewiesenen Fahrzeugen und deren Status; abgeschlossene Einsätze auf Wunsch.
- Ein Einsatz öffnet sich als schlanke Detailansicht (Ort, Fahrzeuge, Freitext-Einträge), ohne eigene Lagekarte; auf der Lagekarte des Rahmeneinsatzes ist er erkennbar.

## Sicherheit

- Einsätze anlegen, Fahrzeuge zuweisen und Einsätze abschließen nur mit Bearbeitungsrecht im Rahmeneinsatz (`02`).
- Isolation: Kein Einsatz, kein Fahrzeug und kein Eintrag ist aus einem anderen Rahmeneinsatz erreichbar.

## Offene Fragen

- Haben Abschnitte eigene Eigenschaften (Leitung, Bereich auf der Karte) oder sind sie nur eine Gruppierung?
- Gehen Freitext-Einträge eines Einsatzes in den PDF/A-Abschluss (`11`) des Rahmeneinsatzes ein?

## Akzeptanzkriterien

- Ein Einsatz lässt sich unter einem Rahmeneinsatz anlegen, mit Fahrzeugen aus dem Pool besetzen und abschließen; die Fahrzeuge sind danach wieder im Pool.
- Das Rahmen-ETB zeigt nur Eröffnung und Abschluss des Einsatzes; Statuswechsel stehen im ETB des Einsatzes und im technischen Protokoll des Rahmeneinsatzes.
- Ein Fahrzeug lässt sich nicht zwei offenen Einsätzen zugleich zuweisen.
- Tests für Zuweisung, automatische Rückkehr, Protokollierung und Isolation zwischen Rahmeneinsätzen.
