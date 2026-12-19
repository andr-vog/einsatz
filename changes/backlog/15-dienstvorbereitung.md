# Feature: Dienstvorbereitung

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Begriffe: siehe `UBIQUITOUS_LANGUAGE.md` (Rahmeneinsatz, ETB, technisches Einsatzprotokoll, Eingesetztes Fahrzeug, Ansichtslink, Abschnitt).

## Ziel

Ein Dienst (z. B. ein Sanitätsdienst am Wochenende) lässt sich vorab vorbereiten, ohne dass ein ETB läuft: Lagekarte, Abschnitte, Fahrzeuge, Besatzung und Ansichtslinks stehen, wenn der Dienst beginnt. Das ETB beginnt erst mit „Dienst eröffnen“; vorher geht alles ins technische Einsatzprotokoll.

## Vor der Umsetzung

- `13` lesen: Rahmeneinsatz, Abschnitte und Einsätze; `12`/`06`: eingesetzte Fahrzeuge, FMS-Status, `statusJournalTarget`.
- `02` lesen: Führung „bereitet Rahmeneinsätze vor“; Mitarbeit nur mit Zuweisung.

## Entscheidungen

- **Status:** Rahmeneinsätze haben drei Zustände: **Vorbereitung** (`planned`), **aktiv** (`active`), **abgeschlossen** (`closed`). `FrameOperationStatus` wird `"planned" | "active" | "closed"`.
- **Migration 041:** Der Status-Check von `frame_operations` erlaubt `planned`. Neue Spalten `planned_start timestamptz` (optional, „geplanter Beginn“) und `not_conducted boolean NOT NULL DEFAULT false` (nur bei `closed` wahr, per Check). Neue Arten im technischen Protokoll: `dienst-vorbereitet`, `dienst-eröffnet`, `dienst-nicht-durchgeführt`. Bestehende Daten bleiben unverändert (alle aktiv oder abgeschlossen, `not_conducted` falsch).
- **Migration 042:** Arten `stelle-angelegt`, `stelle-umbenannt` und `geplanter-beginn-geändert` im technischen Protokoll.
- **Geplanter Beginn:** optional, im Formular als Datum und Uhrzeit auf der Berliner Uhr (Europe/Berlin) eingegeben und so angezeigt; gespeichert als Zeitpunkt. In der Vorbereitung ändern Admin und Führung ihn über „Geplanten Beginn ändern“ im Menü der Lageansicht, auch auf keinen; jede Änderung steht im technischen Protokoll („Geplanter Beginn: alt → neu“). Nach der Eröffnung lehnt der Server jede Änderung ab.
- **Anlegen:** „Dienst vorbereiten“ auf `/rahmeneinsaetze` (Admin, Führung) mit Bezeichnung, Beschreibung und geplantem Beginn. Wie jeder neue Rahmeneinsatz übernimmt er den Standardausschnitt der Organisation. Er beginnt **ohne** ETB-Eintrag; das technische Protokoll hält „Dienst vorbereitet“ fest (mit Nutzer). „Neuer Rahmeneinsatz“ bleibt unverändert (sofort aktiv, „Rahmeneinsatz eröffnet“ im ETB).
- **In Vorbereitung erlaubt** (wer es auch im aktiven Rahmeneinsatz darf): Lagekarte vollständig bearbeiten (Kartenzeichen, Bereiche, KML- und Bild-Overlays, Standardausschnitt, Traccar-Zuordnung), Abschnitte anlegen und umbenennen, Fahrzeuge einsetzen und herauslösen, FMS-Status, Sprechwunsch, Besatzung, Verknüpfung mit Kartenzeichen, Ansichtslinks, Zuweisung von Mitarbeit. Mitarbeit arbeitet nur in Rahmeneinsätzen mit, denen sie zugewiesen ist (wie bisher).
- **Stellen in der Vorbereitung:** anlegen und umbenennen (wer es auch im aktiven Rahmeneinsatz darf) ohne ETB-Eintrag, stattdessen im technischen Protokoll („Stelle „UHSt 1“ angelegt“, „Stelle „UHSt 1“ umbenannt in „UHSt Nord““). Auch dann wird die Rahmeneinsatz-Zeile zuerst gesperrt, wie in `stations.ts` beschrieben. Die Ansicht „Stärke“ zeigt die Stellen, aber weder Summe noch Meldeformular.
- **In Vorbereitung nicht erlaubt:** jeder ETB-Eintrag, also manuelle Einträge, Stärkemeldungen und „Gesamtstärke melden“, und Einsätze anlegen (ein Einsatz beginnt mit einem ETB-Eintrag). Abschließen gibt es nur als „Nicht durchgeführt“.
- **Protokoll in der Vorbereitung:** Einsetzen, Herauslösen, Besatzung, FMS-Status und Sprechwunsch stehen nur im technischen Protokoll, nie im ETB. Traccar bewegt Kartenzeichen auch in der Vorbereitung; „veraltet“ und „wieder live“ stehen wie bisher nur im technischen Protokoll. Ansichtslinks funktionieren auch in der Vorbereitung.
- **Statusprüfung serverseitig an einer Stelle:**
  - `appendEntry` weist jeden ETB-Eintrag in einen Rahmeneinsatz in Vorbereitung ab („Der Dienst ist in Vorbereitung; das ETB beginnt mit „Dienst eröffnen“.“). Damit kann kein Pfad ins ETB einer Vorbereitung schreiben.
  - `lockOpenFrameOperation` lässt Vorbereitung und aktiv zu und liefert den Status; die Fahrzeug-Ereignisse schreiben ihn ins ETB nur, wenn er aktiv ist.
  - `lockActiveFrameOperation` lässt nur aktiv zu; Einsätze anlegen nutzt es („Einsätze lassen sich erst nach „Dienst eröffnen“ anlegen.“).
- **„Dienst eröffnen“** (Admin, Führung; nur aus der Vorbereitung): Status aktiv, `started_at` = Eröffnungszeitpunkt, erster ETB-Eintrag „Dienst eröffnet“ (Typ `rahmeneinsatz-eröffnet`, Urheber der eröffnende Nutzer, Zeitstempel wie jeder Eintrag) und „Dienst eröffnet“ im technischen Protokoll. Der ETB-Eintrag hält den vorbereiteten Stand fest, je Art eine Zeile und nur was es gibt: „Dienst eröffnet“, darunter „Abschnitte: Nord, Süd“, „Stellen: UHSt 1, UHSt 2“ und „Fahrzeuge: RK 83/1 (0/1/2/3), RK 85/1 (0/0/2/2), gesamt 0/1/4/5“ (Gesamtbesatzung ab zwei Fahrzeugen; Einsätze gibt es noch keine). Ohne Vorbereitetes steht nur „Dienst eröffnet“. Ab dann gelten die bisherigen Regeln. Ein zweites Eröffnen (gleichzeitig oder später) ändert nichts. Steckt ein Fahrzeug oder Helfer noch in einem laufenden Rahmeneinsatz, fragt der Dialog je Eintrag „übernehmen“ oder „nicht einplanen“ und nennt beim Fahrzeug die Besatzung, die mitgeht. Hat sich bei Übernommenem seit dem Dialog etwas geändert (Status, Einsatz, Besatzung), öffnet sich nichts und die Seite zeigt den neuen Stand. Der laufende Rahmeneinsatz erfährt die Übernahme sofort (Live-Aktualisierung); sein ETB sagt „RK 83/1 an „Weinfest“ übergeben“ (Spezifikation 27).
- **„Nicht durchgeführt“** (Admin, Führung; nur aus der Vorbereitung): Status abgeschlossen mit `not_conducted`, ohne ETB-Eintrag; „Dienst nicht durchgeführt“ im technischen Protokoll. Wie beim Abschließen werden alle Ansichtslinks gelöscht. Der Rahmeneinsatz bleibt lesbar, ist nicht löschbar und lässt sich nicht wieder öffnen.
- **Übersicht `/rahmeneinsaetze`:** drei Gruppen mit Überschrift: „In Vorbereitung“ (nach geplantem Beginn, ohne Beginn zuletzt, dann nach Bezeichnung), „Aktiv“ und „Abgeschlossen“ (je neueste zuerst). Leere Gruppen fallen weg. Eine Vorbereitung zeigt ihren geplanten Beginn; ein nicht durchgeführter Rahmeneinsatz trägt statt „abgeschlossen“ das Abzeichen „nicht durchgeführt“. Das Aktionsmenü bietet je Status: Vorbereitung „Dienst eröffnen“ und „Nicht durchgeführt“ (je mit Bestätigung), aktiv „Abschließen“, abgeschlossen „Wieder öffnen“ (nicht bei „nicht durchgeführt“).
- **Kopfzeile der Lageansicht:** Abzeichen „in Vorbereitung“ (orange) mit geplantem Beginn, „aktiv“ (grün), „abgeschlossen“ bzw. „nicht durchgeführt“ (grau). In der Vorbereitung bietet das Menü Admin und Führung „Dienst eröffnen“ (mit Bestätigung).
- **Lageansicht in der Vorbereitung:** Das ETB zeigt statt des Formulars den Hinweis, dass es mit „Dienst eröffnen“ beginnt; „Stärke“ bietet „+ Stelle“ und Umbenennen mit dem Hinweis, dass Stärkemeldungen mit „Dienst eröffnen“ beginnen; die Einsatzliste bietet „Abschnitte …“, aber nicht „Neuer Einsatz“.

## Sicherheit

- Anlegen, Eröffnen und „Nicht durchgeführt“ nur Admin und Führung (Recht `einsätze-führen`), serverseitig geprüft.
- Für jede in der Vorbereitung verbotene Aktion ein Test, der die Ablehnung durch den Server pinnt (manueller ETB-Eintrag, Stärkemeldung, Gesamtstärke, Einsatz anlegen) und dass dabei nichts ins ETB gelangt.
- Den geplanten Beginn ändern nur Admin und Führung (Recht `einsätze-führen`) und nur in der Vorbereitung, serverseitig geprüft.
- Isolation unverändert: Mitarbeit nur in zugewiesenen Rahmeneinsätzen, auch in der Vorbereitung.

## Entschiedene Fragen

- Soll sich der geplante Beginn nachträglich ändern lassen? **Ja**, in der Vorbereitung durch Admin und Führung, auch auf keinen; jede Änderung im technischen Protokoll. Nach der Eröffnung nicht mehr.
- Sollen Stellen schon in der Vorbereitung angelegt werden können? **Ja**, anlegen und umbenennen ohne ETB-Eintrag, nur im technischen Protokoll. Stärkemeldungen und „Gesamtstärke melden“ bleiben bis zur Eröffnung gesperrt.
- Was hält der Eröffnungseintrag fest? Den vorbereiteten Stand (Abschnitte, Stellen, eingesetzte Fahrzeuge mit Besatzung), siehe „Dienst eröffnen“.
