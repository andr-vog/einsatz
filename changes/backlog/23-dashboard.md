# 23 Dashboard für den ELW

**Status:** Entwurf mit offenen Fragen (06.12.2026). Erst nach Andreas' Entscheidung umsetzen.

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Begriffe: siehe `UBIQUITOUS_LANGUAGE.md` (Rahmeneinsatz, Einsatz, Eingesetztes Fahrzeug, Fahrzeugstatus, Sprechwunsch, Stelle, Stärkemeldung, Summe, Patientenprotokoll, Bereitstellungsraum). Bezug: Spezifikation 17 (Mehrfensterbetrieb, Kartenfenster als Muster), 18 (Raster im Hauptfenster), 19 (Bereitstellungsraum), 21 (Offline-Modus), 22 (UHS-Modul, Zahlen je UHS und UHS-Bereich).

## Ziel

Im ELW soll ein Bildschirm (dritter Monitor, Fernseher an der Wand, Tablet) die Lage **auf einen Blick** zeigen, zusammengestellt aus **Bausteinen**: Fahrzeuge mit Status, UHS-Belegung, Einsätze, Stärke, ETB, ggf. Lagekarte. Welche Bausteine wo und wie groß stehen, ist frei konfigurierbar (Andreas, 06.12.2026: „beliebig konfigurierbar“).

## Abgrenzung

- Das **Raster im Hauptfenster** (Spez. 18) bleibt der Arbeitsplatz zum Disponieren. Das Dashboard ist eine **Anzeige**: Es zeigt, wer wo steht, und führt per Klick ins Hauptfenster, wo bearbeitet wird.
- Das **Kartenfenster** (Spez. 17) bleibt die bearbeitbare Lagekarte. Ein Kartenbaustein im Dashboard zeigt nur.
- Keine Gesundheitsdaten: Patienten und UHS erscheinen nur als Zahlen und P-Nummern (wie Spez. 22, Entscheidung 4 und 6).

## Begriffe (neu)

- **Dashboard** (`Dashboard`): eine benannte Zusammenstellung von **Bausteinen** in einem Raster, gespeichert auf dem Server und für jeden Rahmeneinsatz verwendbar (Vorlage, nicht Teil des Rahmeneinsatzes).
- **Baustein** (`DashboardWidget`): ein Kasten im Dashboard mit Art (z. B. „Fahrzeuge“), Position, Größe und eigenen Einstellungen (z. B. Filter).
- **Dashboard-Fenster** (`/dashboard`): das Fenster, das ein Dashboard für den Rahmeneinsatz des Hauptfensters zeigt, wie das Kartenfenster.

## Vorschlag

### Fenster und Aufruf

- Neue Seite `/dashboard`, die wie `/karte` **dem Hauptfenster desselben Rechners folgt** (BroadcastChannel aus Spez. 17). Dazu `/rahmeneinsaetze/[id]/dashboard` als feste Adresse (Lesezeichen, Fernseher).
- Knopf **„Dashboard“** in der Kopfzeile der Lageansicht neben „Karte“; öffnet nur auf Klick ein benanntes Fenster, ein zweiter Klick holt es nach vorne. Manifest-Shortcut „Dashboard“.
- Ohne Hauptfenster (Fernseher, Tablet): zeigt den **einzigen laufenden Rahmeneinsatz**; laufen mehrere, eine Auswahl. Das Dashboard-Fenster schließt sich **nicht** mit dem Hauptfenster (anders als das Kartenfenster), weil es oft allein läuft.
- Oben eine schmale Kopfzeile: Rahmeneinsatz-Nummer und Bezeichnung, Uhr, Einsatzdauer, Live-Punkt, Auswahl des Dashboards, „Bearbeiten“, „Vollbild“.

### Raster und Bearbeiten

- **12 Spalten**, Zeilenhöhe fest (ca. 80 px bei 100 %), Bausteine belegen ganze Zellen (z. B. 6 × 4). Das Raster füllt die Breite; die Höhe wächst nach unten.
- **„Bearbeiten“** schaltet um: Bausteine ziehen (Kopfleiste), Größe an der Ecke ändern, „+ Baustein“ öffnet die Liste der Arten, ⚙ am Baustein öffnet seine Einstellungen, 🗑 entfernt ihn. Pfeiltasten als Alternative zum Ziehen (Barrierefreiheit). „Fertig“ speichert, „Abbrechen“ verwirft.
- Bausteine rutschen nach oben nach (kein Überlappen), wie man es von solchen Rastern kennt. Eigene Umsetzung mit CSS Grid und Pointer-Events, **keine neue Abhängigkeit**.
- Unter 48 em (Handy) stehen die Bausteine in einer Spalte untereinander, in Rasterreihenfolge; bearbeitet wird am PC.

### Speicherung

- Dashboards liegen **auf dem Server** (Tabelle `dashboards`: Name, Aufbau als JSON mit Schemaprüfung, geändert von/um). Migration **082** (081 belegt das UHS-Modul, PR #144).
- **Das Gerät merkt sich, welches Dashboard es zeigt** (`localStorage`), nicht das Konto: Am Fernseher und am ELW-Platz wechseln die Personen, der Bildschirm bleibt.
- Ein Dashboard „Standard“ wird mit der Migration angelegt (siehe Bausteine Etappe 1) und kann nicht gelöscht werden; weitere legt man an, kopiert, benennt um, löscht.
- Anlegen und Ändern im Systemprotokoll (ohne Inhalt). Live: Ändert jemand ein Dashboard, aktualisieren sich alle Fenster, die es zeigen.

### Bausteine

| Baustein | Inhalt | Einstellungen |
|---|---|---|
| **Fahrzeuge** | Kachel je eingesetztem Fahrzeug: Funkrufname, Typ, FMS-Status in Farbe und Zahl, Sprechwunsch blinkend, „E 3“ bzw. Pool bzw. Bereitstellungsraum, Besatzung | Filter (alle / Pool / im Einsatz / Gliederung / Typ / Status), Sortierung (Status, Funkrufname), Kachelgröße |
| **Statusübersicht** | Anzahl Fahrzeuge je FMS-Status als große Zahlen, Sprechwünsche | welche Status |
| **Einsätze** | Offene Einsätze: „E 3“ in Nadelfarbe, Stichwort, Ort, Fahrzeuge, Alter seit Meldung; neue kurz hervorgehoben | nur offene / auch abgeschlossene der letzten x Stunden, Abschnitt |
| **Stärke** | Summe (F/UF/E/G) groß, darunter je Stelle die letzte Meldung mit Uhrzeit | nur Summe / mit Stellen |
| **Patienten** | in Versorgung / gesamt, „ohne Einsatz“; nur Zahlen wie in der Mobilansicht | – |
| **UHS-Belegung** | je UHS und UHS-Bereich „Behandlung liegend 3/4“, voll rot (Spez. 22, Etappe 2) | welche UHS |
| **ETB** | die letzten Einträge, nur lesend, neueste oben | Anzahl, Typ (alle / nur Funk / ohne Status) |
| **Lagekarte** | die Lagekarte nur lesend, fester oder dem Kartenfenster folgender Ausschnitt | Ausschnitt, Ebenen |
| **Bereitstellung** | je Bereitstellungsraum die Fahrzeuge im Raum (Spez. 19) | welcher Raum |
| **Notiz** | Freitext pro Rahmeneinsatz (z. B. Funkkanäle, Lagehinweis), von Führung änderbar | Schriftgröße |
| **Uhr** | große Uhr, Einsatzdauer | – |

- Ein Klick auf ein Fahrzeug, einen Einsatz oder einen ETB-Eintrag öffnet ihn **im Hauptfenster** desselben Rechners (wie die Stecknadel im Kartenfenster); ohne Hauptfenster passiert nichts.
- Jeder Baustein zeigt nur, was die Rolle sehen darf (Mitarbeit nur zugewiesene Rahmeneinsätze, Patientenzahlen nur wie in Lageansicht/Mobilansicht).

### Großbildschirm

- **Vollbild** per Knopf (Fullscreen API), **Bildschirm bleibt an** (Screen Wake Lock), solange das Dashboard offen ist.
- **Zoom je Gerät** (Schrift/Raster 100–200 %), damit ein Fernseher aus 3 m lesbar ist; gemerkt im `localStorage`.
- Hell/dunkel folgt der App-Einstellung; ein dunkles Dashboard ist im Fahrzeug nachts angenehmer (Schalter je Gerät).

### Offline

- Kein Laden ohne Netz. Ein offenes Dashboard behält bei Netzausfall den letzten Stand, graut ihn leicht aus und zeigt „Stand 19:42 · keine Verbindung“; beim Wiederverbinden lädt es neu.
- Der Service Worker aus Spez. 21 nimmt `/dashboard` nicht auf.

### Live-Daten

- Die Bausteine laden über eine Funktion je Rahmeneinsatz (ein Abruf für alle Bausteine) und aktualisieren sich über den bestehenden SSE-Event-Bus des Rahmeneinsatzes. Keine eigene Abfrage je Baustein im Sekundentakt.

## Etappen

1. Dashboard-Fenster, Raster mit Bearbeiten, Speicherung (Migration 082), Vollbild/Zoom/Wake Lock, Bausteine **Fahrzeuge, Statusübersicht, Einsätze, Stärke, Patienten, ETB, Uhr**. Standard-Dashboard: Fahrzeuge (8 × 6), Statusübersicht (4 × 2), Patienten (4 × 2), Uhr (4 × 2), Einsätze (6 × 4), ETB (6 × 4).
2. **UHS-Belegung** (sobald Spez. 22 Etappe 2 die Zahlen liefert), **Lagekarte**, **Bereitstellung**, **Notiz**.
3. (falls gewünscht) **Anzeigegerät** per QR-Code ohne Konto, nur Dashboard lesend, wie Raumgerät/UHS-Gerät.

## Offene Fragen (mit Empfehlung)

1. **Anzeige oder Arbeitsfläche?** Empfehlung: **Anzeige**, Bearbeiten (Status setzen, zuweisen) bleibt im Hauptfenster; Klick öffnet dort. Alternative: Bausteine voll bedienbar (doppelte Bedienwege, viel mehr Aufwand und Tests).
2. **Raster:** Empfehlung: **freies 12-Spalten-Raster** mit Ziehen und Größe ändern. Alternative: feste Aufteilungen (2 × 2, 3 Spalten …), in jedes Feld ein Baustein (einfacher, aber nicht „beliebig“).
3. **Speicherung:** Empfehlung: **benannte Dashboards auf dem Server, das Gerät merkt sich die Wahl**. Alternativen: je Benutzerkonto, oder nur im Browser des Geräts.
4. **Wer darf Dashboards anlegen und ändern?** Empfehlung: **Admin und Führung**; Mitarbeit und Einsatzleiter mobil wählen nur aus. Alternative: alle, die die Lageansicht sehen.
5. **Bezug:** Empfehlung: folgt dem **Hauptfenster des Rechners**, ohne Hauptfenster der einzige laufende Rahmeneinsatz bzw. Auswahl. Alternative: ein Dashboard über **alle laufenden Rahmeneinsätze** zusammen (z. B. Fahrzeuge aller Dienste) – als eigener Baustein später möglich.
6. **Bausteine in Etappe 1:** Empfehlung wie oben (Fahrzeuge, Status, Einsätze, Stärke, Patienten, ETB, Uhr); UHS-Belegung kommt mit Spez. 22 Etappe 2, Karte in Etappe 2. Fehlt dir ein Baustein?
7. **Großbildschirm:** Empfehlung: Vollbild, Wake Lock, Zoom je Gerät, dunkles Design wählbar. Reicht das?
8. **Fernseher ohne Anmeldung (Anzeigegerät per QR)?** Empfehlung: **erst Etappe 3**; bis dahin meldet sich am Fernseher ein Konto an (Sitzung bleibt wie gewohnt). Alternative: gleich in Etappe 1.
9. **Offline:** Empfehlung: letzter Stand bleibt sichtbar mit Hinweis, kein Laden ohne Netz.
10. **Mobilansicht (/m):** Empfehlung: **kein Dashboard für Einsatzleiter mobil** in Etappe 1, die Mobilansicht bleibt schlank. Alternative: EL mobil darf ein Dashboard wählen (nur lesend, eine Spalte).

## Akzeptanzkriterien

- Knopf „Dashboard“ öffnet das Dashboard-Fenster, ein zweiter Klick holt es nach vorne; es zeigt den Rahmeneinsatz des Hauptfensters und wechselt mit.
- Im Bearbeiten-Modus lassen sich Bausteine hinzufügen, verschieben (Maus und Tastatur), in der Größe ändern, einstellen und entfernen; „Fertig“ speichert, andere Fenster mit demselben Dashboard zeigen die Änderung live.
- Ein Statuswechsel, ein neuer Einsatz, eine Stärkemeldung oder ein ETB-Eintrag erscheint ohne Neuladen in den betroffenen Bausteinen.
- Kein Baustein zeigt Namen oder Befunde von Patienten.
- Ohne Netz bleibt der letzte Stand mit Hinweis sichtbar.
- Tests für Rechte (Seiten, Aktionen), Schemaprüfung des Aufbaus, Raster-Logik (Nachrutschen, Kollision, Tastatur), jeden Baustein und das Folgen des Hauptfensters.
