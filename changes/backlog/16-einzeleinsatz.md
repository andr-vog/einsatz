# Feature: Einzeleinsatz

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Begriffe: siehe `UBIQUITOUS_LANGUAGE.md` (Rahmeneinsatz, Einsatz, Einsatzstelle, ETB, Pool, Einsetzen/Herauslösen, Zuweisen).

## Ziel

Ein einzelner Einsatz (z. B. ein Brandsicherheitsdienst oder eine Alarmierung zu einer Einsatzstelle) lässt sich ohne vorher angelegten Rahmeneinsatz anlegen und führen. Wird die Lage größer, wird er zum Rahmeneinsatz erweitert und läuft als dessen E 1 weiter.

## Vor der Umsetzung

- `13` lesen: Einsätze unter einem Rahmeneinsatz, Einsatzstelle, Zuweisen, Abschluss.
- `15` lesen: Status und Übersicht der Rahmeneinsätze, Dienstvorbereitung.

## Entscheidungen

- **Art eines Rahmeneinsatzes:** neue Spalte `frame_operations.kind` mit `frame` („Rahmeneinsatz“, bisher) oder `single` („Einzeleinsatz“). Migration 043, Bestand = `frame`. Technisch bleibt ein Einzeleinsatz ein Rahmeneinsatz mit genau einem Einsatz (E 1); dieselben Tabellen, dieselben Rechte, dieselbe Route `/rahmeneinsaetze/[id]`.
- **Wer darf anlegen:** wie bei Rahmeneinsätzen heute, also Admin und Führung (Recht `einsätze-führen`). Mitarbeit darf keinen Rahmeneinsatz anlegen und damit auch keinen Einzeleinsatz; sie arbeitet in einem Einzeleinsatz mit, wenn sie ihm zugewiesen ist.
- **„Einsatz anlegen“:** dasselbe Formular wie „Neuer Einsatz“ (Bezeichnung Pflicht, Stichwort, Ort, Melder, Freitext, Einsatzstelle, „Gemeldet um“ für einen abweichenden Meldezeitpunkt), ohne Abschnitt und ohne vorhandene Kartenzeichen. Eine Transaktion legt einen aktiven Einzeleinsatz (Name = Bezeichnung) und darin E 1 an, mit Organisations-Ausschnitt.
  - Einsatzstelle: keine, „Neues Zeichen in der Kartenmitte“ (Mitte des Organisations-Ausschnitts) oder nach „Auf Karte suchen“ der erste Treffer höchstens 25 km von dieser Mitte, wie beim Anlegen eines Einsatzes.
  - Kartenausschnitt: mit Einsatzstelle zentriert auf sie (Zoom 16), sonst der Organisations-Ausschnitt.
  - ETB: Das Rahmen-ETB bekommt nur „Einsatz eröffnet: Bezeichnung – Stichwort … – Ort … – Melder …“ (ohne Nummer, kein „Rahmeneinsatz eröffnet“), der Freitext wird erster Eintrag im ETB von E 1. Technisches Protokoll wie bei jedem Einsatz.
- **Oberfläche im Einzeleinsatz:**
  - Ein ETB: Rahmen-ETB und ETB von E 1 chronologisch zusammen. Jeder Eintrag zeigt seine gespeicherte Nummer: aus dem ETB von E 1 ohne Zusatz („#7“), aus dem Rahmen-ETB mit Kennung („#R 3“). Nach dem Erweitern bleiben alle angezeigten Nummern gleich: Das Rahmen-ETB eines erweiterten Einzeleinsatzes zeigt weiter „R …“ (erkennbar an `frame_operations.expanded_at`, nicht am ETB), das ETB von E 1 seine Nummern. Die angezeigte Nummer bestimmt eine Stelle (`entryNumberLabel` in `src/journal/entry-number.ts`), die auch ein späterer Export (PDF/A, `11`) nutzt. Neue Einträge gehen ins ETB von E 1; Korrigieren und Annullieren wie gewohnt.
  - Keine E-Nummern, keine Abschnitte, kein Hauptbereich „Einsätze“.
  - Fahrzeuge: „Fahrzeug hinzufügen“ setzt ein Fahrzeug ein und weist es E 1 zu (eine Transaktion; ETB „… eingesetzt“, Protokoll Einsetzen und Zuweisung). „Entfernen“ holt es aus E 1 zurück und löst es heraus (eine Transaktion). Wie Einsetzen und Herauslösen nur Admin und Führung; Status, Sprechwunsch und Besatzung auch Mitarbeit. Ein Fahrzeug ist im Einzeleinsatz immer E 1 zugewiesen, deshalb stehen Statuswechsel im ETB.
  - Einsatzstelle: Stecknadel mit der Bezeichnung statt „E 1 Bezeichnung“; auf Ansichtslinks nur „Einsatz“. Gespeichert bleibt die Komposition mit „E 1“, damit sie nach dem Erweitern stimmt.
  - Kopfzeile: Abzeichen „Einzeleinsatz“ neben dem Status.
- **Abschließen:** schließt E 1 und den Einzeleinsatz zusammen (Fahrzeuge zurück in den Pool, Ansichtslinks gelöscht); im ETB nur „Einsatz abgeschlossen: Bezeichnung“. **Wieder öffnen** öffnet beide wieder („Einsatz wieder geöffnet: …“); die Fahrzeuge kehren nicht zurück.
- **„Zum Rahmeneinsatz erweitern“** (Admin, Führung; nur ein aktiver Einzeleinsatz): `kind` wird `frame` und `expanded_at` der Zeitpunkt (Migration 044, in derselben Transaktion; nur zusammen mit `kind = frame` erlaubt), ETB-Eintrag im Rahmen-ETB „Zum Rahmeneinsatz erweitert – bisheriger Einsatz ist Einsatz 1“ (Typ `rahmeneinsatz-erweitert`), Protokoll `zum-rahmeneinsatz-erweitert`. Ab dann die normale Rahmeneinsatz-Ansicht mit E 1, Abschnitten und weiteren Einsätzen. Nicht umkehrbar; ein zweites Erweitern ändert nichts.
- **Serverseitige Sperren im Einzeleinsatz:** weitere Einsätze anlegen („Weitere Einsätze gibt es erst nach „Zum Rahmeneinsatz erweitern“.“), Abschnitte anlegen und umbenennen („Abschnitte gibt es erst nach „Zum Rahmeneinsatz erweitern“.“), „Fahrzeug hinzufügen“ in einen Rahmeneinsatz (nur im Einzeleinsatz).
- **Startseite `/`:** statt der Weiterleitung drei große Kacheln „Einsatz anlegen“, „Dienst vorbereiten“ (beide Admin, Führung) und „Rahmeneinsätze“ (alle), darunter die laufenden Einzel- und Rahmeneinsätze und die Vorbereitungen, die die Rolle sieht (Mitarbeit nur zugewiesene). Auf dem Handy untereinander, große Tippflächen. „Dienst vorbereiten“ öffnet dasselbe Formular wie in der Übersicht.
- **Übersicht `/rahmeneinsaetze`:** ein Einzeleinsatz trägt das Abzeichen „Einzeleinsatz“; „Einsatz anlegen“ steht auch dort.

## Sicherheit

- Anlegen und Erweitern nur Admin und Führung, Fahrzeug hinzufügen und entfernen nur Admin und Führung, serverseitig geprüft.
- Für jede Sperre im Einzeleinsatz ein Test, der die Ablehnung durch den Server pinnt.
- Isolation unverändert: Mitarbeit nur in zugewiesenen Einzeleinsätzen.

## Offene Fragen

- ~~Soll Mitarbeit künftig Einzeleinsätze anlegen dürfen (etwa für den Sanitätsdienst vor Ort)?~~ Entfällt: Die Rolle Mitarbeit gibt es seit Spezifikation 24 nicht mehr; Einsätze legen Admin und Führung an.
- Soll der Name des Rahmeneinsatzes beim Erweitern änderbar sein?
