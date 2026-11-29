# Feature: Rahmeneinsatz, Abschnitte und Einsätze

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Begriffe: siehe `UBIQUITOUS_LANGUAGE.md` (Rahmeneinsatz, Abschnitt, Einsatz).

## Ziel

Eine Lage wird in drei Ebenen geführt: Der **Rahmeneinsatz** (z. B. ein Marathon-Sanitätsdienst) führt ETB, Lagekarte und Fahrzeugpool. Darunter gibt es optional **Abschnitte**. Die kleinste Ebene ist der **Einsatz**, z. B. ein verletzter Läufer an Kilometer 23. Fahrzeuge aus dem Pool werden Einsätzen zugewiesen und kehren nach deren Abschluss von selbst in den Pool zurück.

## Vor der Umsetzung

- Der frühere „Einsatz“ ist bereits zum Rahmeneinsatz umbenannt (Schritt 1, siehe unten); Einsätze (Schritt 2) und Abschnitte (Schritt 3) sind umgesetzt.
- Stammdaten (Fahrzeugliste) und `12` lesen: Der Fahrzeugpool eines Rahmeneinsatzes besteht aus eingesetzten Fahrzeugen der Fahrzeugliste.
- `06` lesen: Status nach FMS und Übersicht bauen auf diesem Feature auf.

## Entscheidung: Umbenennung

- Der heutige Einsatz wird zum **Rahmeneinsatz** umbenannt: Tabellen, Routen, Bezeichner, Oberflächentexte und `UBIQUITOUS_LANGUAGE.md`. Alle bestehenden Daten (ETB, Lagekarte, Stärke, technisches Protokoll, Ansichtslinks) gehören danach zum Rahmeneinsatz; die Migration verliert nichts.
- Darunter entsteht die neue Ebene **Einsatz** mit eigener Tabelle. Bestehende Lagen haben nach der Migration keine Einsätze.
- Umgesetzt (Schritt 1, `feature/rahmeneinsatz-umbenennung`): Tabellen `frame_operations`, `frame_operation_log`, `frame_operation_members`, `frame_operation_vehicles` und Spalten `frame_operation_id` (Migration 036, ohne Datenverlust), Bezeichner `FrameOperation`/`frameOperationId`, Routen `/rahmeneinsaetze` und `/rahmeneinsaetze/[id]`. Die alten Routen `/operations/…` leiten dauerhaft weiter (308); die Ansichtslinks `/view/[token]` bleiben unverändert gültig.
- Namen der neuen Ebenen: Einsatz = `incidents`/`Incident`, Route `/rahmeneinsaetze/[id]/einsaetze/[nummer]`; Abschnitt = `sections`/`Section` (bewusst nicht `Area`, um Verwechslung mit dem Bereich zu vermeiden).

## Umsetzung in drei Schritten

1. `feature/rahmeneinsatz-umbenennung`: Umbenennung ohne Verhaltensänderung (erledigt, siehe oben).
2. `feature/einsaetze`: Einsätze unter einem Rahmeneinsatz mit den Regeln unten (erledigt):
   - Migration 037: Tabelle `incidents` (laufende Nummer je Rahmeneinsatz, `owns_site` für eine selbst angelegte Einsatzstelle), `journal_entries.incident_id` (ETB je Einsatz, Nummern je ETB) und `frame_operation_vehicles.incident_id` (Zuweisung), beide über einen zusammengesetzten Fremdschlüssel an einen Einsatz desselben Rahmeneinsatzes gebunden. Die Meilensteine des Rahmeneinsatzes heißen seitdem `rahmeneinsatz-eröffnet`/`-geschlossen`.
   - Oberfläche: Hauptbereich „Einsätze“ in der Lageansicht (Liste, Detailansicht, Formular); in der Fahrzeugübersicht „E 3“ am Fahrzeug und „Einsatz zuweisen …“.
3. `feature/abschnitte`: optionale Abschnitte zwischen Rahmeneinsatz und Einsatz (erledigt):
   - Migration 038: Tabelle `sections` (Name je Rahmeneinsatz eindeutig ohne Rücksicht auf Groß- und Kleinschreibung, nicht löschbar) und `incidents.section_id`, über einen zusammengesetzten Fremdschlüssel an einen Abschnitt desselben Rahmeneinsatzes gebunden.
   - Abschnitte anlegen und umbenennen dürfen Admin, Führung und Mitarbeit (mit Zuweisung); einem Abschnitt zuordnen oder daraus lösen darf, wer den Einsatz bearbeiten darf. Anlegen, Umbenennen und Zuordnen stehen im technischen Protokoll, nicht im ETB; die Eröffnung eines Einsatzes nennt seinen Abschnitt.
   - Oberfläche: „Abschnitte …“ in der Einsatzliste, Feld „Abschnitt“ im Formular, Liste nach Abschnitt filterbar und gruppierbar („Ohne Abschnitt“ für den Rest); in der Fahrzeugübersicht „E 3 · Nord“. Die Lagekarte zeigt keine Abschnitte.

## Entscheidungen

- **Anlegen:** Bezeichnung Pflicht; optional Stichwort (eigenes Freitextfeld), Ort, Melder, Freitext (wird erster Eintrag im ETB des Einsatzes) und ein abweichender Meldezeitpunkt (Nachtragung; Standard ist die Anlagezeit). Bezeichnung, Stichwort, Ort, Melder und Meldezeitpunkt bleiben änderbar; jede Änderung steht im technischen Protokoll des Rahmeneinsatzes.
- **Nummerierung:** laufende Nummer je Rahmeneinsatz ab 1. Anzeige „E 3“ auf der Karte und in Listen, „Einsatz 3“ in Texten und im ETB.
- **Einsatzort auf der Lagekarte:** Beim Anlegen mit Ort auf der Karte entsteht ein mit dem Einsatz verknüpftes Kartenzeichen „Einsatzstelle“ mit dem DV-102-Grundzeichen „Anlass, Ereignis“ (ohne Symbol, weil ein Einsatz nicht immer eine verletzte Person ist) und der Bezeichnung „E 3“; es entsteht in der Kartenmitte oder, nur nach einem Klick auf „Auf Karte suchen“ neben dem Ort, genau am ersten Treffer der Adresssuche höchstens 25 km von der Kartenmitte (die Suche bevorzugt Treffer nahe der Kartenmitte; weiter entfernte gelten als nicht gefunden, mit Hinweis). Ohne den Knopf wird nichts übertragen. Es lässt sich auf der Lagekarte verschieben; gibt der Einsatz es beim Bearbeiten ab, wird es entfernt. Alternativ ist ein vorhandenes Kartenzeichen wählbar. Nach dem Abschluss wird das Zeichen ausgeblendet, nicht gelöscht; ein Schalter „Abgeschlossene zeigen“ blendet es (ausgegraut) wieder ein. Ein nur gewähltes, vorhandenes Kartenzeichen bleibt sichtbar und verliert lediglich den Hinweis auf den abgeschlossenen Einsatz.
- **Rechte:** Einsätze anlegen, Fahrzeuge zuweisen und Einsätze abschließen dürfen Admin, Führung und Mitarbeit (mit Zuweisung zum Rahmeneinsatz). Wieder öffnen nur Führung und Admin.
- **Umdisponieren:** Ein Fahrzeug darf direkt von einem offenen Einsatz in einen anderen wechseln; im technischen Protokoll als Rückkehr in den Pool plus Zuweisung. Ein zugewiesenes Fahrzeug lässt sich nicht aus dem Pool herauslösen („erst zurück in den Pool“).
- **Abschluss eines Einsatzes:** Seine Fahrzeuge kehren in derselben Transaktion in den Pool zurück, ihr FMS-Status bleibt. Ein abgeschlossener Einsatz nimmt keine Zuweisungen und keine ETB-Einträge mehr an.
- **Wieder öffnen eines Einsatzes:** nur Führung und Admin, mit „Einsatz 3 wieder geöffnet“ im Rahmen-ETB und im technischen Protokoll. Fahrzeuge kehren dabei nicht automatisch zurück.
- **Abschluss des Rahmeneinsatzes:** Offene Einsätze werden automatisch mit abgeschlossen (je mit Abschluss-Eintrag im Rahmen-ETB und Rückkehr der Fahrzeuge in den Pool); der Bestätigungsdialog listet sie auf. Nach „Wieder öffnen“ des Rahmeneinsatzes bleiben seine Einsätze abgeschlossen.
- **ETB eines Einsatzes:** vollwertig mit demselben Formular (Von/An/Weg, Korrigieren, Annullieren). Technisch Einträge in `journal_entries` mit `incident_id`, Nummernfolge je ETB.
- **Ansichtslinks:** Auf der nur lesenden Karte erscheint die Einsatzstelle nur als „E 3“, ohne Bezeichnung und ohne zugewiesene Fahrzeuge; Liste, Details und ETB eines Einsatzes zeigen sie nicht.
- **PDF/A (`11`):** Die ETBs der Einsätze gehen als eigener Teil je Einsatz nach dem Rahmen-ETB ein.
- **Abschnitte:** vorerst nur eine Gruppierung, ohne Leitung und ohne Bereich auf der Karte.
- **Detailansicht:** innerhalb der Lageansicht neben der Einsatzliste (neuer Hauptbereich „Einsätze“), auf dem Handy als Vollbild.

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

- Einsätze anlegen, Fahrzeuge zuweisen und Einsätze abschließen nur mit Bearbeitungsrecht im Rahmeneinsatz (`02`): Admin, Führung und zugewiesene Mitarbeit; wieder öffnen nur Führung und Admin.
- Isolation: Kein Einsatz, kein Fahrzeug und kein Eintrag ist aus einem anderen Rahmeneinsatz erreichbar.

## Offene Fragen

- Keine; die bisherigen Fragen (Eigenschaften der Abschnitte, Einsatz-ETB im PDF/A) sind unter „Entscheidungen“ beantwortet.

## Akzeptanzkriterien

- Ein Einsatz lässt sich unter einem Rahmeneinsatz anlegen, mit Fahrzeugen aus dem Pool besetzen und abschließen; die Fahrzeuge sind danach wieder im Pool.
- Das Rahmen-ETB zeigt nur Eröffnung und Abschluss des Einsatzes; Statuswechsel stehen im ETB des Einsatzes und im technischen Protokoll des Rahmeneinsatzes.
- Ein Fahrzeug lässt sich nicht zwei offenen Einsätzen zugleich zuweisen.
- Tests für Zuweisung, automatische Rückkehr, Protokollierung und Isolation zwischen Rahmeneinsätzen.
