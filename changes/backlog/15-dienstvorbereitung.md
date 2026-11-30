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
- **Geplanter Beginn:** optional, im Formular als Datum und Uhrzeit auf der Berliner Uhr (Europe/Berlin) eingegeben und so angezeigt; gespeichert als Zeitpunkt. Vorerst nur beim Anlegen zu setzen.
- **Anlegen:** „Dienst vorbereiten“ auf `/rahmeneinsaetze` (Admin, Führung) mit Bezeichnung, Beschreibung und geplantem Beginn. Wie jeder neue Rahmeneinsatz übernimmt er den Standardausschnitt der Organisation. Er beginnt **ohne** ETB-Eintrag; das technische Protokoll hält „Dienst vorbereitet“ fest (mit Nutzer). „Neuer Rahmeneinsatz“ bleibt unverändert (sofort aktiv, „Rahmeneinsatz eröffnet“ im ETB).
- **In Vorbereitung erlaubt** (wer es auch im aktiven Rahmeneinsatz darf): Lagekarte vollständig bearbeiten (Kartenzeichen, Bereiche, KML- und Bild-Overlays, Standardausschnitt, Traccar-Zuordnung), Abschnitte anlegen und umbenennen, Fahrzeuge einsetzen und herauslösen, FMS-Status, Sprechwunsch, Besatzung, Verknüpfung mit Kartenzeichen, Ansichtslinks, Zuweisung von Mitarbeit. Mitarbeit arbeitet nur in Rahmeneinsätzen mit, denen sie zugewiesen ist (wie bisher).
- **In Vorbereitung nicht erlaubt:** jeder ETB-Eintrag, also manuelle Einträge, Stellen anlegen und umbenennen, Stärkemeldungen, „Gesamtstärke melden“ (alle schreiben ins ETB), und Einsätze anlegen (ein Einsatz beginnt mit einem ETB-Eintrag). Abschließen gibt es nur als „Nicht durchgeführt“.
- **Protokoll in der Vorbereitung:** Einsetzen, Herauslösen, Besatzung, FMS-Status und Sprechwunsch stehen nur im technischen Protokoll, nie im ETB. Traccar bewegt Kartenzeichen auch in der Vorbereitung; „veraltet“ und „wieder live“ stehen wie bisher nur im technischen Protokoll. Ansichtslinks funktionieren auch in der Vorbereitung.
- **Statusprüfung serverseitig an einer Stelle:**
  - `appendEntry` weist jeden ETB-Eintrag in einen Rahmeneinsatz in Vorbereitung ab („Der Dienst ist in Vorbereitung; das ETB beginnt mit „Dienst eröffnen“.“). Damit kann kein Pfad ins ETB einer Vorbereitung schreiben.
  - `lockOpenFrameOperation` lässt Vorbereitung und aktiv zu und liefert den Status; die Fahrzeug-Ereignisse schreiben ihn ins ETB nur, wenn er aktiv ist.
  - `lockActiveFrameOperation` lässt nur aktiv zu; Einsätze anlegen nutzt es („Einsätze lassen sich erst nach „Dienst eröffnen“ anlegen.“).
- **„Dienst eröffnen“** (Admin, Führung; nur aus der Vorbereitung): Status aktiv, `started_at` = Eröffnungszeitpunkt, erster ETB-Eintrag „Dienst eröffnet“ (Typ `rahmeneinsatz-eröffnet`, Urheber der eröffnende Nutzer, Zeitstempel wie jeder Eintrag) und „Dienst eröffnet“ im technischen Protokoll. Ab dann gelten die bisherigen Regeln. Ein zweites Eröffnen (gleichzeitig oder später) ändert nichts.
- **„Nicht durchgeführt“** (Admin, Führung; nur aus der Vorbereitung): Status abgeschlossen mit `not_conducted`, ohne ETB-Eintrag; „Dienst nicht durchgeführt“ im technischen Protokoll. Wie beim Abschließen werden alle Ansichtslinks gelöscht. Der Rahmeneinsatz bleibt lesbar, ist nicht löschbar und lässt sich nicht wieder öffnen.
- **Übersicht `/rahmeneinsaetze`:** drei Gruppen mit Überschrift: „In Vorbereitung“ (nach geplantem Beginn, ohne Beginn zuletzt, dann nach Bezeichnung), „Aktiv“ und „Abgeschlossen“ (je neueste zuerst). Leere Gruppen fallen weg. Eine Vorbereitung zeigt ihren geplanten Beginn; ein nicht durchgeführter Rahmeneinsatz trägt statt „abgeschlossen“ das Abzeichen „nicht durchgeführt“. Das Aktionsmenü bietet je Status: Vorbereitung „Dienst eröffnen“ und „Nicht durchgeführt“ (je mit Bestätigung), aktiv „Abschließen“, abgeschlossen „Wieder öffnen“ (nicht bei „nicht durchgeführt“).
- **Kopfzeile der Lageansicht:** Abzeichen „in Vorbereitung“ (orange) mit geplantem Beginn, „aktiv“ (grün), „abgeschlossen“ bzw. „nicht durchgeführt“ (grau). In der Vorbereitung bietet das Menü Admin und Führung „Dienst eröffnen“ (mit Bestätigung).
- **Lageansicht in der Vorbereitung:** ETB und Stärke zeigen statt Formularen den Hinweis, dass sie mit „Dienst eröffnen“ beginnen; die Einsatzliste bietet „Abschnitte …“, aber nicht „Neuer Einsatz“.

## Sicherheit

- Anlegen, Eröffnen und „Nicht durchgeführt“ nur Admin und Führung (Recht `einsätze-führen`), serverseitig geprüft.
- Für jede in der Vorbereitung verbotene Aktion ein Test, der die Ablehnung durch den Server pinnt (manueller ETB-Eintrag, Stelle anlegen, Stärkemeldung, Gesamtstärke, Einsatz anlegen) und dass dabei nichts ins ETB gelangt.
- Isolation unverändert: Mitarbeit nur in zugewiesenen Rahmeneinsätzen, auch in der Vorbereitung.

## Offene Fragen

- Soll sich der geplante Beginn nachträglich ändern lassen?
- Sollen Stellen schon in der Vorbereitung angelegt werden können (dann ohne ETB-Eintrag, nur im technischen Protokoll)?
