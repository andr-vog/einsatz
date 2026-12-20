# Feature: Einsatzabschluss mit PDF/A-Archiv und Versand

Allgemeine Vorgaben: siehe `00-uebersicht.md`.

**Stand (20.12.2026):** umgesetzt. Überholt: „genau ein Archiv, keine Fassungen“ (Entscheidung 30.11.) gilt nicht mehr; seit Spezifikation 27 (Nachtrag nach Abschluss) entstehen weitere Fassungen. Dateiname und Versandprotokoll nennen die Fassung.

## Ziel

Beim Abschließen eines Einsatzes werden das ETB und das technische Einsatzprotokoll als PDF/A gespeichert, damit die Dokumentation unveränderlich in die Akte geht. Ein Dialog bietet an, das Archiv per E-Mail zu versenden. Abgeschlossene Einsätze bleiben lesbar, sind aber nicht mehr bearbeitbar.

## Vor der Umsetzung

- `etb-exportieren.md` lesen: Es beschreibt dasselbe Problem (ETB in die Akte) und wird von diesem Feature mit erledigt.
- Abschließen und „Wieder öffnen“ analysieren (`src/server/frame-operations/frame-operation-lifecycle.ts`, `src/app/rahmeneinsaetze/lifecycle-actions.ts`, `FrameOperationLifecycleActions.tsx`). Heute ist ein abgeschlossener Einsatz wieder zu öffnen; das widerspricht „nicht mehr bearbeitbar“ und muss entschieden werden (siehe Offene Fragen).
- Prüfen, welche Aktionen heute auf abgeschlossenen Einsätzen noch schreiben (z. B. `appendEntry` nach Abschluss, Kartenobjekte, Stärkemeldungen).

## Anforderungen

### Archiv beim Abschließen
- Abschließen erzeugt in derselben Transaktion bzw. unmittelbar danach ein PDF/A-Dokument (PDF/A-2b oder -3b) mit:
  - Kopf: Einsatzname, Beschreibung, Beginn, Abschluss, abschließender Nutzer.
  - ETB vollständig in Nummernfolge, mit Zeitstempel, Typ, Urheber, Von/An/Weg; Korrekturen und Annullierungen als sichtbare Historie (durchgestrichene Fassungen mit Urheber und Zeitstempel).
  - Nach `13`: nach dem ETB des Rahmeneinsatzes je Einsatz ein eigener Teil mit seinem Kopf (Nummer, Bezeichnung, Stichwort, Ort, Melder, Melde-, Eröffnungs- und Abschlusszeit, Abschnitt) und seinem ETB in derselben Form (Entscheidung aus `13`).
  - Technisches Einsatzprotokoll vollständig, mit Zeit, Ereignis und Nutzer.
  - Optional: Stärkemeldungen und Summenverlauf, ein Kartenausschnitt der Lagekarte zum Abschlusszeitpunkt.
- Schriften eingebettet, Zeitzone Europe/Berlin, Seitenzahlen und Erzeugungszeitpunkt auf jeder Seite.
- Eine Prüfsumme (SHA-256) des PDFs wird gespeichert und im technischen Einsatzprotokoll vermerkt.
- Das PDF wird serverseitig gespeichert und ist nicht änderbar oder löschbar (wie Einsatz und Protokoll). Ein erneutes Abschließen nach „Wieder öffnen“ (falls erlaubt) erzeugt eine neue Fassung, die alte bleibt erhalten.
- Nachtrag nach Abschluss (Spezifikation 27, Migration 097): Kommt nach dem Archiv noch ein offline vor dem Abschluss erfasster ETB-Eintrag an, entsteht gleich eine weitere Fassung des Archivs (Fassung 2, 3 …); die früheren bleiben unverändert und sind mit `?fassung=1` herunterladbar. Das technische Einsatzprotokoll vermerkt „Archiv neu erzeugt, Fassung 2 nach Nachtrag“ mit Prüfsumme. Scheitert das, bietet das Menü wieder „Archiv erzeugen“.
- Scheitert die PDF-Erzeugung, bleibt der Einsatz abgeschlossen; der Fehler wird angezeigt und die Erzeugung lässt sich wiederholen. Das wird im technischen Einsatzprotokoll vermerkt.
- Die gespeicherten PDFs eines Einsatzes sind in der Einsatzansicht herunterladbar.

### Versand per E-Mail
- Nach erfolgreichem Abschluss öffnet sich ein Dialog: Empfänger (mehrere, mit Vorschlägen aus früheren Versänden), Betreff und Text vorbelegt, PDF als Anhang.
- Der Dialog lässt sich überspringen; der Versand ist später aus der Einsatzansicht erneut möglich.
- SMTP-Zugang über Umgebungsvariablen, in `README.md` dokumentiert. Ohne Konfiguration fehlt der Versand-Dialog, alles andere funktioniert; eine halbe Konfiguration hält den Server nicht an (wie bei Traccar: Warnung im Log, Hinweis für Admins).
- Jeder Versand (Empfänger, Zeitpunkt, Nutzer, Ergebnis, Fassung) steht im technischen Einsatzprotokoll. Verschickt wird die neueste Fassung, und nur, wenn ihr kein Nachtrag fehlt; PDF, Fassung und diese Prüfung kommen aus einer Abfrage. Der Anhang heißt „<Name> (Fassung N) - Archiv.pdf“.

### Abgeschlossene Einsätze
- Lesbar: Lagekarte, ETB, Stärke und technisches Protokoll werden angezeigt.
- Nicht bearbeitbar: Keine Eingabefelder und Aktionen in der Oberfläche; serverseitig weist jede schreibende Action einen abgeschlossenen Einsatz ab, unabhängig von der Oberfläche. Einzige Ausnahme ist der Nachtrag nach Abschluss (Spezifikation 21, Punkt 3).
- Live-Positionen aus Traccar bewegen Kartenzeichen eines abgeschlossenen Einsatzes nicht (heute schon so).

## Sicherheit

- PDF-Download und Versand nur für angemeldete Nutzer mit Zugriff auf den Einsatz (Rollen aus `02`).
- Empfängeradressen validieren; keine Header-Injection über Betreff oder Namen.
- Der Versand ist eine Schnittstelle zu einem Fremdsystem (Mailserver). Laut `00-uebersicht.md` sind solche Schnittstellen außer Traccar nicht vorgesehen; diese Ausnahme ist bewusst aufgenommen.

## Entscheidungen (30.11.2026)

- **Abschluss endgültig:** „Wieder öffnen“ für Rahmeneinsätze entfällt. ~~Es gibt genau ein Archiv je Rahmeneinsatz, keine Fassungen.~~ Überholt durch Spezifikation 27: Ein Nachtrag nach Abschluss erzeugt eine weitere Fassung (siehe oben). Einsätze unter einem aktiven Rahmeneinsatz lassen sich weiter wieder öffnen.
- **Ablage in der Datenbank** (`frame_operation_archives`, `bytea`), damit das Archiv im Datenbank-Backup liegt; Trigger sperren Ändern, Löschen und Leeren.
- **Bibliothek:** `pdfkit` mit `subset: "PDF/A-2b"` und eingebetteter Liberation Sans (OFL). veraPDF prüft in der CI ein Beispiel-Archiv (`npm run ci:archive-sample`).
- **Reihenfolge:** Erst Archiv, Download und Schreibschutz (dieser Schritt); der Versand per E-Mail folgt als eigener Schritt.
- **Schreibschutz:** zentral in `frameOperationAction` und `handleUpload`, dazu im Domänencode für ETB und Stärke (`lockJournalOfFrameOperation`). Ausnahmen (`whenClosed`) nur für die Übergänge selbst und „Archiv erzeugen“.

## Offen

- Annullierungen speichern seit Migration 052 Urheber und Zeitpunkt; das Archiv zeigt sie unter dem durchgestrichenen Text („annulliert 30.11.2026, 09:20:00, bernd“). Ältere Annullierungen stehen weiter nur als „ANNULLIERT“ da.
- Optional: Stärkemeldungen mit Summenverlauf und ein Kartenausschnitt zum Abschlusszeitpunkt.

## Entscheidungen Versand per E-Mail (06.12.2026)

- **SMTP-Zugang** wie die anderen Dienst-Schlüssel auch im Admin unter Einstellungen (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`; verschlüsselt, Umgebung hat Vorrang). Nur mit TLS: Port 465 von Anfang an, sonst STARTTLS als Pflicht.
- **Nur das Archiv** (ETB und technisches Protokoll) geht per E-Mail, nie die PDF/A der Patientenprotokolle (Gesundheitsdaten).
- **Wer:** Admin und Führung, wie der Abschluss. Höchstens 20 Empfänger, nur schlichte Adressen.
- **Vorschläge:** Alle früheren Empfänger werden vorgeschlagen, die jüngsten zuerst (Tabelle `archive_mail_recipients`, Migration 077). Vorbelegt ist niemand: Die des letzten Versands gehörten oft zu einem anderen Rahmeneinsatz (Spezifikation 27).
- **Protokoll:** Jeder Versand, auch ein gescheiterter, steht im technischen Einsatzprotokoll (`archiv-versendet`, `archiv-versand-fehlgeschlagen`) mit Empfängern, Betreff und Prüfsumme bzw. Antwort des Mailservers.

## Akzeptanzkriterien

- Abschließen eines Einsatzes erzeugt ein PDF/A, das veraPDF als konform bestätigt und das ETB samt Korrektur-Historie sowie das technische Einsatzprotokoll enthält.
- Das PDF und seine Prüfsumme sind gespeichert und im technischen Einsatzprotokoll vermerkt; das PDF ist herunterladbar und nicht löschbar.
- Der Versand-Dialog verschickt das PDF an die angegebenen Empfänger und protokolliert den Versand; ohne SMTP-Konfiguration fehlt er.
- Jede schreibende Action auf einem abgeschlossenen Einsatz schlägt serverseitig fehl.
- Tests für PDF-Inhalt, Prüfsumme, Versand (Mailserver gemockt), Schreibschutz und das Verhalten ohne SMTP-Konfiguration.
