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
- **Keine Pop-ups:** Kein `window.open`, keine automatische Platzierung auf dem zweiten Bildschirm (keine Window Management API). Das Kartenfenster ist ein stehendes Fenster, das der Nutzer zu Dienstbeginn einmal selbst öffnet und auf den zweiten Bildschirm legt.
- **Kartenfenster ist bearbeitbar:** alles, was die Lagekarte in der Lageansicht kann (Kartenzeichen setzen, verschieben und bearbeiten, Bereiche, Overlays, Ebenen, Standortanzeige, „Einsatz hier anlegen“, Stecknadel öffnet den Einsatz). Kein reines Lagebild.
- **Keine Mini-Karte** im Hauptfenster: Ist ein Kartenfenster offen, zeigt das Hauptfenster keine Karte.
- **Zwei Plätze, je zwei Bildschirme:** Die Kopplung der Fenster gilt **je Rechner und Browser**. Ein Platz folgt nicht dem anderen. Die Live-Aktualisierung bleibt für alle gleich.
- **Karte folgt neuen Einsätzen:** Wird im Rahmeneinsatz ein Einsatz mit Einsatzstelle angelegt, gleich von wem und an welchem Platz, springt jedes offene Kartenfenster dorthin.
- **Kein eigener Windows-Client:** Die App läuft als installierte Web-App in Edge oder Chrome.

## Anforderungen

### Kartenfenster als stehendes Fenster
- Neue Seite `/karte`: ein Kartenfenster, das **dem Hauptfenster desselben Rechners folgt**. Öffnet das Hauptfenster einen Rahmeneinsatz, zeigt das Kartenfenster dessen Lagekarte, wechselt es den Rahmeneinsatz, wechselt die Karte mit. Ohne geöffneten Rahmeneinsatz zeigt es „Wartet auf einen Rahmeneinsatz im Hauptfenster“.
- Daneben `/rahmeneinsaetze/[id]/karte` für eine feste Karte eines Rahmeneinsatzes (z. B. als Lesezeichen); `/karte` leitet intern dorthin bzw. lädt dessen Inhalt.
- Inhalt: nur die Lagekarte im Vollbild mit allen Bearbeitungsfunktionen, schmale Kopfzeile (Bezeichnung, Status, Live-Verbindung), Live-Aktualisierung wie die Lageansicht. Gleiche Rechte wie die Lageansicht (Mitarbeit nur in zugewiesenen Rahmeneinsätzen). Ein abgeschlossener Rahmeneinsatz zeigt die Karte nur lesend.
- Öffnen ohne Pop-up: Das Web-App-Manifest bekommt einen Shortcut „Kartenfenster“ (`/karte`), erreichbar per Rechtsklick auf das App-Symbol in der Taskleiste. Alternativ ein zweites App-Fenster (Strg+N) und darin „Kartenfenster“ auf der Startseite. Die installierte Web-App merkt sich Größe und Bildschirm jedes Fensters.
- Dialoge, die aus der Karte kommen (z. B. „Einsatz hier anlegen“, Kartenzeichen bearbeiten), öffnen im Kartenfenster selbst.

### Hauptfenster im Zwei-Fenster-Modus
- Solange an diesem Rechner ein Kartenfenster offen ist, blendet die Lageansicht ihre Karte ganz aus und nutzt die Breite für ETB und Seitenleiste. Schließt das Kartenfenster, kommt die Karte zurück; die Lageansicht funktioniert also auch allein, etwa am Laptop.
- Erkennung über `BroadcastChannel` mit Lebenszeichen (z. B. alle 2 s, nach 5 s ohne Zeichen gilt das Kartenfenster als geschlossen). Ohne `BroadcastChannel` bleibt alles wie heute.

### Kopplung der Fenster (je Rechner)
- Hauptfenster → Karte: Welcher Rahmeneinsatz offen ist, bestimmt das Hauptfenster. Wer einen Einsatz, ein Fahrzeug oder ein Kartenzeichen auswählt, bringt es im Kartenfenster ins Bild.
- Karte → Hauptfenster: Ein Klick auf eine Stecknadel oder ein Kartenzeichen mit Einsatz öffnet den Einsatz im Hauptfenster. Gibt es kein Hauptfenster, öffnet das Kartenfenster seinen eigenen Dialog.
- „Einsatz hier anlegen“ im Kartenfenster öffnet das Formular im Kartenfenster. Danach wählt das Hauptfenster den neuen Einsatz aus.
- Über den Kanal gehen nur IDs und Positionen, keine Daten. Was angezeigt wird, kommt immer vom Server.

### Karte folgt neuen Einsätzen
- Legt jemand im Rahmeneinsatz einen Einsatz mit Einsatzstelle an (auch per „Einsatz hier anlegen“ oder im Einzeleinsatz), springt jedes offene Kartenfenster dieses Rahmeneinsatzes auf die Einsatzstelle (mittlerer Zoom, z. B. 16) und hebt die Stecknadel kurz hervor.
- Dafür trägt das Live-Ereignis des Rahmeneinsatzes in diesem Fall die ID des neuen Einsatzes; die Position holt das Kartenfenster wie jede Änderung vom Server. Ansichtslinks springen nicht.
- Hat ein Nutzer die Karte in den letzten Sekunden selbst bewegt oder zeichnet gerade, wartet der Sprung, bis er fertig ist, damit niemandem die Karte unter der Maus wegläuft.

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

## Offene Fragen

- Soll „Karte folgt neuen Einsätzen“ im Kartenfenster abschaltbar sein (z. B. für eine ruhige Lagedarstellung), oder gilt es immer?

## Akzeptanzkriterien

- Ein über den Manifest-Shortcut geöffnetes Kartenfenster zeigt die Lagekarte des Rahmeneinsatzes, den das Hauptfenster desselben Rechners zeigt, und wechselt mit. Die App öffnet dabei nie selbst ein Fenster.
- Mit offenem Kartenfenster zeigt die Lageansicht keine Karte. Nach dem Schließen ist sie innerhalb weniger Sekunden zurück.
- Legt jemand an einem anderen Platz einen Einsatz mit Einsatzstelle an, springen alle Kartenfenster des Rahmeneinsatzes dorthin, aber nicht, während ein Nutzer gerade die Karte bewegt oder zeichnet.
- Auswahl im Hauptfenster bringt das Objekt im Kartenfenster ins Bild, ein Klick auf eine Stecknadel öffnet den Einsatz im Hauptfenster, beides nur am selben Rechner.
- Zwei angemeldete Nutzer an zwei Rechnern, jeder mit Haupt- und Kartenfenster, sehen Änderungen des anderen live. Ein Admin legt in den Stammdaten ein Fahrzeug an, und es erscheint ohne Neuladen in „Fahrzeug einsetzen“.
- Tests für Seiten und Rechte des Kartenfensters, den Kanal (Lebenszeichen, Ausblenden, Folgen des Hauptfensters, Kopplung, Rückfall ohne `BroadcastChannel`), den Sprung zu neuen Einsätzen, die Stammdaten-Meldung, den Manifest-Shortcut und den Konflikthinweis.
