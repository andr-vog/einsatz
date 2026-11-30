# Feature: Koordinaten und What3Words

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Begriffe: siehe `UBIQUITOUS_LANGUAGE.md` (Lagekarte, Einsatz, Einsatzstelle, Suchtreffer).

## Ziel

Orte werden im Einsatz oft als Koordinaten oder What3Words-Adresse durchgegeben (Leitstelle, Rettungsdienst, Notruf-Apps). Die Lagekarte zeigt zu jedem Punkt seine Koordinaten in den üblichen Formaten und seine What3Words-Adresse, und sie findet Orte auch über diese Angaben, bis hin zum Einsatzort eines Einsatzes.

## Vor der Umsetzung

- Die vorhandene Adresssuche lesen (`src/server/geocoder/`, `src/map/useMapSearch.ts`, „Auf Karte suchen“ im Formular eines Einsatzes aus `13`): Rate-Limit, Fehler-Degradierung, Ortsbezug zur Kartenmitte und die Regel „nur auf Knopfdruck“ gelten hier genauso.
- Die Datenschutzerklärung (Abschnitt „Ortssuche“) lesen; sie muss jeden neuen externen Dienst nennen.
- `00-uebersicht.md` schließt Schnittstellen zu Fremdsystemen außer Traccar grundsätzlich aus. What3Words ist davon ausgenommen (siehe Entscheidungen).

## Anforderungen

### Standort eines Punkts
- Ein Klick auf die Lagekarte (außerhalb von Kartenzeichen, Bereichen und Overlays, und nicht während des Platzierens oder Zeichnens) zeigt am Punkt eine kleine Standortanzeige mit:
  - Koordinaten in **Dezimalgrad** (WGS 84, z. B. „53.55108, 9.99368“),
  - Koordinaten in **Grad und Dezimalminuten** (z. B. „53° 33,065′ N, 9° 59,621′ O“),
  - der **UTM-Referenz (MGRS)** auf 1 m (z. B. „32U NE 65833 34035“),
  - der **What3Words-Adresse** (z. B. „///gefüllt.kleiner.nachmittag“), nur auf Knopfdruck,
  - auf Wunsch der **nächsten Adresse** (Rückwärtssuche), nur auf Knopfdruck.
- Jede Angabe lässt sich mit einem Klick in die Zwischenablage kopieren.
- Dezimalgrad, Grad/Minuten und MGRS rechnet die Anwendung selbst, ohne externen Dienst.
- Aus der Standortanzeige heraus lässt sich an diesem Punkt ein Einsatz anlegen; der Punkt wird seine Einsatzstelle (siehe `13`).

### Suche nach Koordinaten und What3Words
- Die Kartensuche erkennt Eingaben in allen oben genannten Formaten und springt zum Punkt, ohne einen externen Dienst zu fragen:
  - Dezimalgrad mit Punkt oder Komma als Dezimalzeichen und mit oder ohne Himmelsrichtung,
  - Grad und Dezimalminuten, Grad/Minuten/Sekunden,
  - MGRS/UTM mit oder ohne Leerzeichen.
- Eine What3Words-Adresse (drei Wörter mit Punkten, optional mit „///“) wird erkannt und nur auf Knopfdruck aufgelöst; der Treffer erscheint wie ein Adresstreffer als **Suchtreffer**.
- Beim Anlegen und Bearbeiten eines Einsatzes nimmt das Feld „Ort“ dieselben Formate an. „Auf Karte suchen“ setzt die Einsatzstelle dann exakt an den Punkt; für Koordinaten ohne Netzanfrage, für What3Words über den Dienst. Beim Bearbeiten wird eine eigene Einsatzstelle dorthin verschoben (im technischen Protokoll vermerkt), sonst entsteht dort eine neue eigene; ein bisher gewähltes Kartenzeichen bleibt stehen. Drei Wörter ohne „///“ fragen erst What3Words und, wenn es sie nicht kennt oder nicht eingerichtet ist, die Adresssuche („Joh.Seb.Bach“ kann eine Adresse sein). Ohne Schlüssel oder bei einem Fehler gibt es einen Hinweis; Ort und Einsatzstelle bleiben, wie sie sind.
- Eine What3Words-Adresse wird zusätzlich in Straße und Hausnummer übersetzt und so im Ort des Einsatzes vermerkt, z. B. „Mönckebergstraße 7, Hamburg (///gefüllt.kleiner.nachmittag)“, damit Kräfte ohne What3Words-App den Ort lesen können. What3Words selbst liefert keine vollständige Straßenadresse, nur den nächstgelegenen Ort; Straße und Hausnummer kommen aus der Rückwärtssuche (Photon, `/reverse`) am aufgelösten Punkt.

### Speicherung und Dokumentation
- Das Dokumentationsformat für Koordinaten ist **Dezimalgrad (WGS 84)**. Die Anwendung speichert Positionen nur so; Grad/Minuten, MGRS und What3Words werden nur bei der Anzeige umgerechnet.
- Stammt eine Koordinate aus einer What3Words-Adresse, wird sie nicht über 30 Tage hinaus als Ableitung der What3Words-Adresse zwischengespeichert; gespeichert wird die Koordinate zu Dokumentationszwecken (Einsatzstelle, ETB).
- Wird zu einer Koordinate die What3Words-Adresse ermittelt, dürfen beide gemeinsam gespeichert werden (z. B. im Ort eines Einsatzes).
- Beim Ort eines Einsatzes wird die What3Words-Adresse nur im Ort-Text vermerkt, im Format „Straße Hausnummer, Ort (///wort.wort.wort)“; findet die Rückwärtssuche nichts, „nahe <nächster Ort aus What3Words> (///wort.wort.wort)“ oder nur „(///wort.wort.wort)“. Die Einsatzstelle wird wie jede Position als Koordinate gespeichert. Weitere What3Words-Daten (ein Koordinaten-Cache, eine eigene Tabelle) gibt es nicht.

### Externe Dienste nur auf Knopfdruck
- What3Words und die Adress-Rückwärtssuche werden, wie die Adresssuche, nur auf ausdrücklichen Knopfdruck angefragt; ohne Klick verlässt kein Ort die Anwendung.
- Die Anfragen laufen serverseitig (nicht aus dem Browser), mit Rate-Limit und Fehler-Degradierung wie bei der Adresssuche.
- Ansichtslinks bieten weder What3Words noch die Rückwärtssuche an (keine Kosten und keine Anfragen durch nicht angemeldete Betrachter).
- Die Datenschutzerklärung nennt die übertragenen Daten (Koordinaten eines Punkts bzw. die drei Wörter) und die Dienste.

## Sicherheit

- Der API-Schlüssel für What3Words kommt aus der Umgebungsvariable `W3W_API_KEY`, wird nie an den Browser ausgeliefert, nicht protokolliert und nicht ins Repository geschrieben. Jede Einheit nutzt ihren eigenen Schlüssel.
- Eingaben werden vor jeder Anfrage geprüft (Form, Länge, gültiger Koordinatenbereich).

## Entscheidungen

- **Kosten und Lizenz:** what3words stellt Einsatzorganisationen den kostenlosen Plan bereit, einschließlich AutoSuggest und der Umwandlung What3Words ↔ Koordinaten. Gespeichert wird nach „Speicherung und Dokumentation“.
- **API-Schlüssel:** aus `W3W_API_KEY`, beschrieben in `README.md`. Beim Start geprüft wie Traccar: Eine fehlende oder unvollständige Konfiguration hält den Server nicht an, sie erscheint als Warnung im Log und als Hinweis für Admins.
- **Ohne Schlüssel:** Alles außer What3Words funktioniert. Die Oberfläche sagt das („What3Words ist nicht eingerichtet“), auch auf eine erkannte What3Words-Eingabe in der Suche.
- **Rückwärtssuche:** über Photon (bereits angebunden, `/reverse`), nur auf Knopfdruck.
- **Ausnahme von `00-uebersicht.md`:** What3Words wird wie die Adresssuche (Photon) als weitere bewusste Schnittstelle zu einem Fremdsystem aufgenommen, nur auf Knopfdruck.

## Umsetzung in Schritten

1. **Koordinaten ohne Netz:** Erkennen und Umrechnen von Dezimalgrad, Grad/Minuten(/Sekunden) und MGRS/UTM als reine Funktionen; Standortanzeige auf der Lagekarte (auch im Ansichtslink) mit Kopieren-Knöpfen; Kartensuche und „Auf Karte suchen“ im Formular eines Einsatzes springen bei Koordinaten ohne Netzanfrage zum Punkt. Eine What3Words-Eingabe wird nur erkannt.
2. **What3Words-Dienst:** serverseitige Anbindung mit `W3W_API_KEY`, Startprüfung, Rate-Limit und Fehler-Degradierung; What3Words in Standortanzeige und Kartensuche auf Knopfdruck, dazu die Rückwärtssuche.
3. **Einsatz mit Koordinate oder What3Words als Ort:** Auflösen im Formular eines Einsatzes, Vermerk von Straße und Hausnummer, „Einsatz hier anlegen“ aus der Standortanzeige. „Einsatz hier anlegen“ öffnet „Neuer Einsatz“ aus `13` mit dem Punkt als Ort (Dezimalgrad) und neuer Einsatzstelle, ohne Netzanfrage; angeboten wird es, wo auch „Neuer Einsatz“ geht (nicht in Vorbereitung, nicht abgeschlossen, nicht im Einzeleinsatz, nicht im Ansichtslink).
4. **Datenschutzerklärung und README:** neue Dienste und übertragene Daten, Einrichtung von `W3W_API_KEY`.

## Akzeptanzkriterien

- Ein Klick auf die Karte zeigt Dezimalgrad, Grad/Minuten und MGRS des Punkts ohne Netzanfrage; What3Words und die nächste Adresse erscheinen erst nach Knopfdruck.
- Die Kartensuche findet einen Punkt aus jedem der genannten Koordinatenformate ohne Netzanfrage, und eine What3Words-Adresse nach Knopfdruck.
- Ein Einsatz lässt sich mit Koordinaten oder What3Words als Ort anlegen; die Einsatzstelle steht exakt am Punkt, What3Words ist zusätzlich als Straße/Hausnummer vermerkt.
- Ohne API-Schlüssel funktioniert alles außer What3Words, und die Oberfläche sagt das.
- Tests für das Erkennen und Umrechnen aller Formate (mit Grenzfällen wie Meridiandurchgängen und UTM-Zonengrenzen), für „nur auf Knopfdruck“ (keine Anfrage ohne Klick), für das Verhalten ohne Schlüssel und dafür, dass Ansichtslinks keine externen Dienste auslösen.
