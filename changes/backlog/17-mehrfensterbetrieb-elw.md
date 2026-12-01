# Feature: Mehrfensterbetrieb im ELW

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Begriffe: siehe `UBIQUITOUS_LANGUAGE.md` (Rahmeneinsatz, Lagekarte, Lageansicht, Einsatz, Einsatzstelle, Kartenzeichen, Stammdaten).

## Ziel

Im ELW arbeiten zwei Plätze mit je zwei Bildschirmen gleichzeitig im selben Rahmeneinsatz, typischerweise Einsatzleiter und Mitarbeit. Ein Admin kann von außen dazukommen und im Hintergrund etwas einstellen, etwa neue Fahrzeuge in den Stammdaten. An jedem Platz zeigt ein Bildschirm die Lagekarte in einem eigenen Fenster, der andere das ETB, die Einsätze, die Fahrzeuge und die Stärke. Beide Fenster sind voll bearbeitbar und folgen einander.

## Ausgangslage (Stand 30.11.2026)

- Mehrere Nutzer gleichzeitig gehen schon: Live-Aktualisierung je Rahmeneinsatz über SSE, ETB-Nummern unter Zeilensperre, beim Bearbeiten eines Einsatzes nur die geänderten Felder.
- Die Lageansicht lässt sich in zwei Fenstern öffnen (je eine Live-Verbindung, höchstens 10 je Nutzer), zeigt aber immer die ganze Ansicht samt Seitenleiste.
- Der zuletzt genutzte Kartenausschnitt liegt je Rahmeneinsatz in `localStorage` (`einsatz:lastView:<id>`). Zwei Fenster überschreiben sich dort gegenseitig.
- Änderungen an den Stammdaten (`/admin/stammdaten`) melden offene Rahmeneinsätze nicht live. Ein neues Fahrzeug erscheint in „Fahrzeug einsetzen“ erst nach dem Neuladen.
- Die App ist als Web-App installierbar (`display: standalone`).

## Entscheidungen (30.11.2026)

- **Zwei-Fenster-Modus ist der Regelfall** in der Einsatzleitung: Es wird immer mit zwei Fenstern gearbeitet, eins für die Karte, eins für alles andere. Die App setzt darauf, statt die Karte als Zusatz anzubieten.
- **Keine Pop-ups, aber ein Knopf „Karte“:** Die App öffnet nie von sich aus ein Fenster und platziert nichts automatisch (keine Window Management API). Ein Knopf „Karte“ in der Lageansicht öffnet auf Klick das Kartenfenster oder holt das vorhandene nach vorne. Das Kartenfenster bleibt danach als stehendes Fenster auf dem zweiten Bildschirm.
- **Kartenfenster ist bearbeitbar:** alles, was die Lagekarte in der Lageansicht kann (Kartenzeichen setzen, verschieben und bearbeiten, Bereiche, Overlays, Ebenen, Standortanzeige, „Einsatz hier anlegen“, Stecknadel öffnet den Einsatz). Kein reines Lagebild.
- **Keine Mini-Karte** im Hauptfenster: Ist ein Kartenfenster offen, zeigt das Hauptfenster keine Karte.
- **Zwei Plätze, je zwei Bildschirme:** Die Kopplung der Fenster gilt **je Rechner und Browser**. Ein Platz folgt nicht dem anderen. Die Live-Aktualisierung bleibt für alle gleich.
- **Karte springt nur am anlegenden Platz:** Legt ein Nutzer einen Einsatz mit Einsatzstelle an, springt nur sein eigenes Kartenfenster dorthin. Die Karten der anderen Plätze behalten ihren Ausschnitt.
- **Schloss auf der Karte:** Ein Schloss-Knopf sperrt die Karte. Gesperrt springt und folgt sie nicht mehr, auch nicht bei eigenen neuen Einsätzen oder Auswahl im Hauptfenster; sie behält ihren Ausschnitt, bis das Schloss wieder geöffnet wird.
- **Kartenfenster steht nicht allein (01.12.):** Schließt das Hauptfenster, schließt sich das Kartenfenster mit. Wechselt das Hauptfenster nur die Seite (z. B. zur Übersicht), bleibt es offen.
- **Hauptfenster vor versehentlichem Schließen schützen (01.12.):** Solange der Rahmeneinsatz läuft, fragt der Browser vor dem Schließen oder Neuladen der Lageansicht nach.
- **Kein eigener Windows-Client:** Die App läuft als installierte Web-App in Edge oder Chrome.

## Anforderungen

### Kartenfenster als stehendes Fenster
- Neue Seite `/karte`: ein Kartenfenster, das **dem Hauptfenster desselben Rechners folgt**. Öffnet das Hauptfenster einen Rahmeneinsatz, zeigt das Kartenfenster dessen Lagekarte, wechselt es den Rahmeneinsatz, wechselt die Karte mit. Ohne geöffneten Rahmeneinsatz zeigt es „Wartet auf einen Rahmeneinsatz im Hauptfenster“.
- Daneben `/rahmeneinsaetze/[id]/karte` für eine feste Karte eines Rahmeneinsatzes (z. B. als Lesezeichen); `/karte` leitet intern dorthin bzw. lädt dessen Inhalt.
- Inhalt: nur die Lagekarte im Vollbild mit allen Bearbeitungsfunktionen, schmale Kopfzeile (Bezeichnung, Status, Live-Verbindung), Live-Aktualisierung wie die Lageansicht. Gleiche Rechte wie die Lageansicht (Mitarbeit nur in zugewiesenen Rahmeneinsätzen). Ein abgeschlossener Rahmeneinsatz zeigt die Karte nur lesend.
- Öffnen: Knopf **„Karte“** in der Kopfzeile der Lageansicht (Desktop). Er öffnet `/karte` nur auf Klick in einem benannten Fenster, sodass ein zweiter Klick das vorhandene Kartenfenster nach vorne holt statt ein weiteres zu öffnen. Zusätzlich bekommt das Web-App-Manifest einen Shortcut „Kartenfenster“ (`/karte`) für den Rechtsklick auf das App-Symbol in der Taskleiste. Die installierte Web-App merkt sich Größe und Bildschirm jedes Fensters.
- Kartenzeichen, Bereiche und Ebenen bearbeitet man im Kartenfenster selbst (Kartenpanel rechts). „Einsatz hier anlegen“ und ein Klick auf eine Stecknadel öffnen Formular bzw. Einsatz im Hauptfenster, wo die Einsätze stehen.

### Hauptfenster im Zwei-Fenster-Modus
- Solange an diesem Rechner ein Kartenfenster offen ist, blendet die Lageansicht ihre Karte ganz aus und nutzt die Breite für ETB und Seitenleiste. Schließt das Kartenfenster, kommt die Karte zurück; die Lageansicht funktioniert also auch allein, etwa am Laptop.
- Erkennung über `BroadcastChannel` mit Lebenszeichen (z. B. alle 2 s, nach 5 s ohne Zeichen gilt das Kartenfenster als geschlossen). Ohne `BroadcastChannel` bleibt alles wie heute.

### Kopplung der Fenster (je Rechner)
- Hauptfenster → Karte: Welcher Rahmeneinsatz offen ist, bestimmt das Hauptfenster. Wer einen Einsatz, ein Fahrzeug oder ein Kartenzeichen auswählt, bringt es im Kartenfenster ins Bild, außer das Schloss ist zu.
- Karte → Hauptfenster: Ein Klick auf eine Stecknadel oder ein Kartenzeichen mit Einsatz öffnet den Einsatz im Hauptfenster; „Einsatz hier anlegen“ öffnet dort „Neuer Einsatz“ mit dem Ort. Gibt es kein Hauptfenster, sagt das Kartenfenster das in einer Meldung.
- Über den Kanal gehen nur IDs und Positionen, keine Daten. Was angezeigt wird, kommt immer vom Server.

### Karte springt zum eigenen neuen Einsatz
- Legt ein Nutzer einen Einsatz mit Einsatzstelle an (im Hauptfenster, per „Einsatz hier anlegen“ im Kartenfenster oder als Einzeleinsatz), springt das Kartenfenster **seines Rechners** auf die Einsatzstelle (Zoom etwa 16) und hebt die Stecknadel kurz hervor. Die Meldung geht über den `BroadcastChannel` des Rechners, nicht über den Server; andere Plätze und Ansichtslinks springen nicht.
- Platziert, zeichnet oder verschiebt der Nutzer gerade etwas auf der Karte (Kartenzeichen, Bereich, Kreis, Bild-Overlay), wartet der Sprung, bis er fertig ist. Ein bloßes Verschieben der Karte von Hand hält ihn nicht auf; wer das will, schließt das Schloss.

### Schloss
- Das Kartenfenster (und die Karte der Lageansicht) hat einen Schloss-Knopf. Geschlossen springt die Karte nicht und folgt keiner Auswahl im Hauptfenster; Verschieben, Zoomen und Bearbeiten von Hand bleiben möglich. Offen gilt wieder alles oben.
- Das Schloss ist sichtbar (geschlossen/offen) und gilt je Fenster; es überlebt ein Neuladen des Fensters (`localStorage` je Rahmeneinsatz), nicht den Wechsel des Rahmeneinsatzes.

### Kartenfenster an das Hauptfenster gebunden
- Jede Seite der App im Hauptfenster (nicht das Kartenfenster und keine Ansichtslinks) sendet ein Lebenszeichen, nicht nur die Lageansicht. Das Kartenfenster bleibt also offen, während das Hauptfenster die Übersicht oder die Stammdaten zeigt, und folgt erst wieder, wenn dort ein Rahmeneinsatz offen ist.
- Bleibt das Lebenszeichen aus (Hauptfenster geschlossen), schließt sich das Kartenfenster. Der Browser erlaubt das nur einem Fenster, das die App selbst geöffnet hat (Knopf „Karte“). Ein anders geöffnetes Kartenfenster (Taskleiste, Lesezeichen) und eines, das gar kein Hauptfenster findet, deckt seine Karte mit „Kein Hauptfenster“ ab, bis wieder eines da ist, und bietet „Fenster schließen“.

### Schutz des Hauptfensters
- Die Lageansicht eines laufenden Rahmeneinsatzes (Vorbereitung oder aktiv) fragt vor dem Schließen oder Neuladen des Fensters nach (`beforeunload`). Den Text bestimmt der Browser; er fragt erst, wenn im Fenster schon geklickt oder getippt wurde. Navigation innerhalb der App und Downloads lösen keine Frage aus; ein abgeschlossener Rahmeneinsatz und das Kartenfenster fragen nicht.

### Kartenausschnitt
- Den zuletzt genutzten Ausschnitt eines Rahmeneinsatzes führt das Kartenfenster. Die ausgeblendete Karte des Hauptfensters schreibt ihn nicht.

### Mehrere Nutzer und Admin im Hintergrund
- Änderungen an den Stammdaten (Fahrzeuge, Gliederungen, Standard-Traccar-Gerät) melden alle offenen Rahmeneinsätze live, damit „Fahrzeug einsetzen“ und die Fahrzeugdaten ohne Neuladen stimmen. Ein globales Ereignis auf dem bestehenden Event-Bus genügt; es überträgt keine Inhalte.
- Ein offener Bearbeiten-Dialog, dessen Objekt ein anderer inzwischen geändert hat, zeigt einen Hinweis („Inzwischen von <Nutzer> geändert“) statt still den alten Stand zu speichern. Gilt mindestens für Einsätze und Kartenzeichen. Bei Einsätzen ist das heute schon entschärft, weil nur geänderte Felder gehen.
- Jede Person meldet sich an ihrem Platz mit dem eigenen Konto an; beide Fenster eines Platzes teilen die Anmeldung. Ein gemeinsames ELW-Konto ist nicht vorgesehen, denn der Urheber im ETB muss stimmen.

### Betrieb
- Der Reverse-Proxy vor der App muss **HTTP/2** sprechen und SSE nicht puffern. Unter HTTP/1.1 begrenzen Browser die Verbindungen auf 6 je Server; Kartenfenster, Hauptfenster und weitere Tabs belegen je eine Live-Verbindung und blockieren sonst normale Anfragen. README, Abschnitt „Betrieb“, mit Beispiel für Caddy.
- README, Abschnitt „Betrieb im ELW“: App in Edge oder Chrome installieren, zu Dienstbeginn Hauptfenster und Kartenfenster öffnen und je auf einen Bildschirm legen, je Platz ein Konto.

## Sicherheit

- Das Kartenfenster ist eine normale angemeldete Seite mit denselben Prüfungen wie die Lageansicht. Der `BroadcastChannel` bleibt im selben Browser und Ursprung und trägt keine schützenswerten Daten.
- `/karte` zeigt nur Rahmeneinsätze, die der angemeldete Nutzer sehen darf; eine ID aus dem Kanal wird wie jede Anfrage serverseitig geprüft.

## Umsetzung

- Schritt 1 (Stammdaten live): `feature/stammdaten-live`.
- Schritt 2 (Kartenfenster, Knopf „Karte“, Kopplung, Manifest-Shortcut): `feature/kartenfenster`.
- Schritt 3 (Sprung zum eigenen neuen Einsatz, Schloss): `feature/karte-schloss`.
- Schritt 4 (Konflikthinweis, Betriebsdoku) folgt.

## Offene Fragen

- Keine.

## Akzeptanzkriterien

- Das Kartenfenster zeigt die Lagekarte des Rahmeneinsatzes, den das Hauptfenster desselben Rechners zeigt, und wechselt mit.
- Mit offenem Kartenfenster zeigt die Lageansicht keine Karte. Nach dem Schließen ist sie innerhalb weniger Sekunden zurück.
- Ein Klick auf „Karte“ öffnet das Kartenfenster, ein zweiter holt es nach vorne; ohne Klick öffnet die App kein Fenster.
- Legt ein Nutzer einen Einsatz mit Einsatzstelle an, springt nur das Kartenfenster seines Rechners dorthin; die Karte des anderen Platzes bleibt, wo sie ist. Mit geschlossenem Schloss springt auch die eigene nicht.
- Auswahl im Hauptfenster bringt das Objekt im Kartenfenster ins Bild, ein Klick auf eine Stecknadel öffnet den Einsatz im Hauptfenster, beides nur am selben Rechner.
- Zwei angemeldete Nutzer an zwei Rechnern, jeder mit Haupt- und Kartenfenster, sehen Änderungen des anderen live. Ein Admin legt in den Stammdaten ein Fahrzeug an, und es erscheint ohne Neuladen in „Fahrzeug einsetzen“.
- Tests für Seiten und Rechte des Kartenfensters, den Kanal (Lebenszeichen, Ausblenden, Folgen des Hauptfensters, Kopplung, Rückfall ohne `BroadcastChannel`), den Sprung zum eigenen neuen Einsatz, das Schloss, den Knopf „Karte“, die Stammdaten-Meldung, den Manifest-Shortcut und den Konflikthinweis.
