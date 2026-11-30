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

- **Kartenfenster ist bearbeitbar:** alles, was die Lagekarte in der Lageansicht kann (Kartenzeichen setzen, verschieben und bearbeiten, Bereiche, Overlays, Ebenen, Standortanzeige, „Einsatz hier anlegen“, Stecknadel öffnet den Einsatz). Kein reines Lagebild.
- **Zwei Plätze, je zwei Bildschirme:** Die Kopplung der Fenster gilt **je Rechner und Browser**. Der Kartenbildschirm eines Platzes folgt den Klicks seines eigenen Hauptfensters, nicht denen des anderen Platzes. Die Live-Aktualisierung bleibt für alle gleich.
- **Kein eigener Windows-Client:** Die App läuft als installierte Web-App in Edge oder Chrome. Das Kartenfenster ist ein zweites App-Fenster.

## Anforderungen

### Kartenfenster
- Neue Seite `/rahmeneinsaetze/[id]/karte`: nur die Lagekarte im Vollbild mit allen Bearbeitungsfunktionen, Kopfzeile schmal (Bezeichnung, Status, Live-Verbindung), Live-Aktualisierung wie die Lageansicht. Gleiche Rechte wie die Lageansicht (Mitarbeit nur in zugewiesenen Rahmeneinsätzen). Ein abgeschlossener Rahmeneinsatz zeigt die Karte nur lesend.
- In der Lageansicht ein Knopf bzw. Menüpunkt „Karte in eigenem Fenster“. Er öffnet das Kartenfenster per `window.open` mit eigenem Fensternamen je Rahmeneinsatz, sodass ein zweiter Klick das vorhandene Fenster nach vorne holt statt ein drittes zu öffnen.
- Wenn verfügbar, platziert der Knopf das Fenster auf dem zweiten Bildschirm (Window Management API `getScreenDetails`, mit Rückfrage des Browsers). Ohne Erlaubnis oder ohne zweiten Bildschirm öffnet es normal; der Nutzer schiebt es selbst hinüber. Die installierte Web-App merkt sich Größe und Position.
- Dialoge, die aus der Karte kommen (z. B. „Einsatz hier anlegen“, Kartenzeichen bearbeiten), öffnen im Kartenfenster selbst.

### Hauptfenster bei ausgelagerter Karte
- Solange an diesem Rechner ein Kartenfenster für den Rahmeneinsatz offen ist, blendet die Lageansicht ihre Karte aus und nutzt die Breite für ETB und Seitenleiste (Desktop-Layout). Schließt das Kartenfenster, kommt die Karte zurück.
- Erkennung über `BroadcastChannel` je Rahmeneinsatz mit Lebenszeichen (z. B. alle 2 s, nach 5 s ohne Zeichen gilt das Kartenfenster als geschlossen). Ohne `BroadcastChannel` bleibt alles wie heute.

### Kopplung der Fenster (je Rechner)
- Hauptfenster → Karte: Wer einen Einsatz, ein Fahrzeug oder ein Kartenzeichen auswählt, bringt es im Kartenfenster ins Bild (bestehendes Verhalten „auf der Karte zeigen“, nur über den Kanal).
- Karte → Hauptfenster: Ein Klick auf eine Stecknadel oder ein Kartenzeichen mit Einsatz öffnet den Einsatz im Hauptfenster. Wo es kein Hauptfenster gibt, öffnet das Kartenfenster seinen eigenen Dialog.
- „Einsatz hier anlegen“ im Kartenfenster öffnet das Formular im Kartenfenster. Danach wählt das Hauptfenster den neuen Einsatz aus.
- Über den Kanal gehen nur IDs und Positionen, keine Daten. Was angezeigt wird, kommt immer vom Server.

### Kartenausschnitt
- Den zuletzt genutzten Ausschnitt eines Rahmeneinsatzes führt das Kartenfenster. Die ausgeblendete Karte des Hauptfensters schreibt ihn nicht.

### Mehrere Nutzer und Admin im Hintergrund
- Änderungen an den Stammdaten (Fahrzeuge, Gliederungen, Standard-Traccar-Gerät) melden alle offenen Rahmeneinsätze live, damit „Fahrzeug einsetzen“ und die Fahrzeugdaten ohne Neuladen stimmen. Ein globales Ereignis auf dem bestehenden Event-Bus genügt; es überträgt keine Inhalte.
- Ein offener Bearbeiten-Dialog, dessen Objekt ein anderer inzwischen geändert hat, zeigt einen Hinweis („Inzwischen von <Nutzer> geändert“) statt still den alten Stand zu speichern. Gilt mindestens für Einsätze und Kartenzeichen. Bei Einsätzen ist das heute schon entschärft, weil nur geänderte Felder gehen.
- Jede Person meldet sich an ihrem Platz mit dem eigenen Konto an. Ein gemeinsames ELW-Konto ist nicht vorgesehen, denn der Urheber im ETB muss stimmen.

### Betrieb
- Der Reverse-Proxy vor der App muss **HTTP/2** sprechen und SSE nicht puffern. Unter HTTP/1.1 begrenzen Browser die Verbindungen auf 6 je Server; Kartenfenster, Hauptfenster und weitere Tabs belegen je eine Live-Verbindung und blockieren sonst normale Anfragen. README, Abschnitt „Betrieb“, mit Beispiel für Caddy.
- README, Abschnitt „Betrieb im ELW“: App in Edge oder Chrome installieren, Kartenfenster öffnen und auf den zweiten Bildschirm legen, je Platz ein Konto.

## Sicherheit

- Das Kartenfenster ist eine normale angemeldete Seite mit denselben Prüfungen wie die Lageansicht. Der `BroadcastChannel` bleibt im selben Browser und Ursprung und trägt keine schützenswerten Daten.
- Die Platzierung auf dem zweiten Bildschirm braucht die Browser-Erlaubnis „Fensterverwaltung“. Ohne sie funktioniert alles, nur ohne automatische Platzierung. In der Content-Security-Policy und der `Permissions-Policy` ist das gegebenenfalls zu erlauben (`window-management=(self)`).

## Offene Fragen

- Soll das Hauptfenster bei ausgelagerter Karte eine **Mini-Karte** behalten (z. B. für den schnellen Blick am Laptop ohne zweiten Bildschirm) oder die Karte ganz ausblenden?
- Soll der Kartenbildschirm eines Platzes optional dem **anderen Platz** folgen können (z. B. „Karte folgt Einsatzleiter“)? Dafür bräuchte es einen Kanal über den Server statt `BroadcastChannel`.

## Akzeptanzkriterien

- „Karte in eigenem Fenster“ öffnet die Lagekarte allein in einem zweiten Fenster, ein zweiter Klick holt dasselbe Fenster nach vorne.
- Mit offenem Kartenfenster zeigt die Lageansicht keine Karte. Nach dem Schließen ist sie innerhalb weniger Sekunden zurück.
- Auswahl im Hauptfenster bringt das Objekt im Kartenfenster ins Bild, ein Klick auf eine Stecknadel öffnet den Einsatz im Hauptfenster, beides nur am selben Rechner.
- Zwei angemeldete Nutzer an zwei Rechnern, jeder mit Haupt- und Kartenfenster, sehen Änderungen des anderen live. Ein Admin legt in den Stammdaten ein Fahrzeug an, und es erscheint ohne Neuladen in „Fahrzeug einsetzen“.
- Tests für Seite und Rechte des Kartenfensters, den Kanal (Lebenszeichen, Ausblenden, Kopplung, Rückfall ohne `BroadcastChannel`), die Stammdaten-Meldung und den Konflikthinweis.
