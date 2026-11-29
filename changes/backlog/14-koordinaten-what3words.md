# Feature: Koordinaten und What3Words

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Begriffe: siehe `UBIQUITOUS_LANGUAGE.md` (Lagekarte, Einsatz, Einsatzstelle, Suchtreffer).

## Ziel

Orte werden im Einsatz oft als Koordinaten oder What3Words-Adresse durchgegeben (Leitstelle, Rettungsdienst, Notruf-Apps). Die Lagekarte zeigt zu jedem Punkt seine Koordinaten in den üblichen Formaten und seine What3Words-Adresse, und sie findet Orte auch über diese Angaben, bis hin zum Einsatzort eines Einsatzes.

## Vor der Umsetzung

- Die vorhandene Adresssuche lesen (`src/server/geocoder/`, `src/map/useMapSearch.ts`, „Auf Karte suchen“ im Formular eines Einsatzes aus `13`): Rate-Limit, Fehler-Degradierung, Ortsbezug zur Kartenmitte und die Regel „nur auf Knopfdruck“ gelten hier genauso.
- Die Datenschutzerklärung (Abschnitt „Ortssuche“) lesen; sie muss jeden neuen externen Dienst nennen.
- `00-uebersicht.md` schließt Schnittstellen zu Fremdsystemen außer Traccar grundsätzlich aus. What3Words wäre wie die Adresssuche (Photon) eine bewusste Ausnahme; das ist vor der Umsetzung zu bestätigen (siehe Offene Fragen).

## Anforderungen

### Standort eines Punkts
- Ein Klick auf die Lagekarte (außerhalb von Kartenzeichen, Bereichen und Overlays, und nicht während des Platzierens oder Zeichnens) zeigt am Punkt eine kleine Standortanzeige mit:
  - Koordinaten in **Dezimalgrad** (WGS 84, z. B. „53.55108, 9.99368“),
  - Koordinaten in **Grad und Dezimalminuten** (z. B. „53° 33,065′ N, 9° 59,621′ O“),
  - der **UTM-Referenz (MGRS)** auf 1 m (z. B. „32U NE 66558 34716“),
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
- Beim Anlegen und Bearbeiten eines Einsatzes nimmt das Feld „Ort“ dieselben Formate an. „Auf Karte suchen“ setzt die Einsatzstelle dann exakt an den Punkt; für Koordinaten ohne Netzanfrage, für What3Words über den Dienst.
- Eine What3Words-Adresse wird zusätzlich in Straße und Hausnummer übersetzt (Rückwärtssuche am aufgelösten Punkt) und so im Ort des Einsatzes vermerkt, z. B. „Mönckebergstraße 7, Hamburg (///gefüllt.kleiner.nachmittag)“, damit Kräfte ohne What3Words-App den Ort lesen können.

### Externe Dienste nur auf Knopfdruck
- What3Words und die Adress-Rückwärtssuche werden, wie die Adresssuche, nur auf ausdrücklichen Knopfdruck angefragt; ohne Klick verlässt kein Ort die Anwendung.
- Die Anfragen laufen serverseitig (nicht aus dem Browser), mit Rate-Limit und Fehler-Degradierung wie bei der Adresssuche.
- Ansichtslinks bieten weder What3Words noch die Rückwärtssuche an (keine Kosten und keine Anfragen durch nicht angemeldete Betrachter).
- Die Datenschutzerklärung nennt die übertragenen Daten (Koordinaten eines Punkts bzw. die drei Wörter) und die Dienste.

## Sicherheit

- Der API-Schlüssel für What3Words kommt aus einer Umgebungsvariable, wird nie an den Browser ausgeliefert, nicht protokolliert und nicht ins Repository geschrieben.
- Eingaben werden vor jeder Anfrage geprüft (Form, Länge, gültiger Koordinatenbereich).

## Offene Fragen

- **Kosten und Lizenz der What3Words-API:** Welcher Tarif deckt den Einsatz (Anzahl Anfragen, Rückwärts- und Vorwärtsauflösung), sind die Bedingungen für Hilfsorganisationen anders, und dürfen Ergebnisse gespeichert werden (Ort eines Einsatzes, PDF/A aus `11`)?
- **API-Schlüssel per Umgebungsvariable:** Name (z. B. `W3W_API_KEY`), Dokumentation in `README.md`, Prüfung beim Start wie bei Traccar (halbe Konfiguration hält den Server nicht an, Warnung im Log, Hinweis für Admins)?
- **Verhalten ohne Schlüssel:** What3Words-Knöpfe ausblenden oder mit Hinweis deaktivieren; eine erkannte What3Words-Eingabe in der Suche mit „What3Words ist nicht eingerichtet“ beantworten?
- **Rückwärtssuche:** Über Photon (bereits angebunden, `/reverse`) oder einen anderen Dienst; welche Genauigkeit gilt als „nächste Adresse“?
- **Ausnahme von `00-uebersicht.md`:** Wird What3Words als weitere bewusste Schnittstelle zu einem Fremdsystem aufgenommen?

## Akzeptanzkriterien

- Ein Klick auf die Karte zeigt Dezimalgrad, Grad/Minuten und MGRS des Punkts ohne Netzanfrage; What3Words und die nächste Adresse erscheinen erst nach Knopfdruck.
- Die Kartensuche findet einen Punkt aus jedem der genannten Koordinatenformate ohne Netzanfrage, und eine What3Words-Adresse nach Knopfdruck.
- Ein Einsatz lässt sich mit Koordinaten oder What3Words als Ort anlegen; die Einsatzstelle steht exakt am Punkt, What3Words ist zusätzlich als Straße/Hausnummer vermerkt.
- Ohne API-Schlüssel funktioniert alles außer What3Words, und die Oberfläche sagt das.
- Tests für das Erkennen und Umrechnen aller Formate (mit Grenzfällen wie Meridiandurchgängen und UTM-Zonengrenzen), für „nur auf Knopfdruck“ (keine Anfrage ohne Klick), für das Verhalten ohne Schlüssel und dafür, dass Ansichtslinks keine externen Dienste auslösen.
