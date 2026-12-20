# 27 Stabilisierungsphase

**Status:** entschieden (Andreas, 19.12.2026: alle Fragen wie empfohlen).

**Stand (20.12.2026):** PR 1–7 umgesetzt und gemergt, dazu die Funde aus dem zweiten und dritten Review (Abschnitte am Ende). Offen: Vollübung (Checkliste `docs/abnahmeuebung.md`), Löschfrist (DSB), Abgleich-Übersicht je Arbeitsplatz. Die Tabellen unten zeigen den Befund vom 19.12. **vor** der Umsetzung, nicht den heutigen Stand.

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Bezug: Spezifikation 11 (Abschluss), 15 (Dienstvorbereitung), 20 (Patientenprotokoll), 21 (Offline-Modus), 24 (Zugänge).

Grundlage: externes Review (Stand 09.12.2026). Geprüft am 19.12. gegen `main`
76b7baf (PR 181); damals war davon noch nichts behoben.

## Ziel

Bis zur Freigabe keine neuen Funktionen. Erst muss gelten: Die angezeigte Lage
ist aktuell oder erkennbar alt, und kein ETB-Eintrag geht verloren oder landet
im falschen ETB, auch wenn mehrere Dinge gleichzeitig schiefgehen.

## Prüfung der Funde

B = bestätigt, T = teilweise, D = bestätigt, aber so entschieden (Spez./Andreas).

### Kritisch

| # | Fund | Urteil | Fundstelle, Befund |
|---|------|--------|--------------------|
| 1 | Offline-Einträge gehen bei vollem/gesperrtem Speicher verloren | **B** | `src/journal/offline-queue.ts` `write()`: Fehler wird verschluckt, nur der Speicher im Fenster wird gesetzt. `enqueue()` und `syncQueue()` lesen aber wieder aus `localStorage` (`read()`): Zweiter Eintrag überschreibt den ersten, Abgleich findet nichts. Keine Meldung. Praktisch selten (localStorage 5 MB, ETB-Text klein; eher Safari privat oder gesperrter Speicher), aber billig zu beheben. |
| 2 | Lagekarte zeigt trotz Verbindung alten Stand | **B** | `public/sw.js` `page()`: `cache.put` steht im selben `try` wie `fetch`; scheitert das Ablegen, wird die frische Antwort verworfen und die alte geliefert. Realistisch, weil der Kachelvorrat (bis 10.000 Kacheln) denselben Speicher füllt. Gleiches Muster in `tile()` und `fromCacheFirst()`: dort fällt dann die Kachel bzw. Programmdatei ganz aus. Verschärfend: `useFrameOperationEvents` lädt beim **ersten** Verbinden nicht neu, nur nach einer Lücke; der alte Stand bleibt bis zur nächsten Änderung. Eine Anzeige „Stand hh:mm“ gibt es nur offline (`OfflineIndicator`). |
| 3 | Fahrzeugübernahme: alter Rahmeneinsatz erfährt nichts | **B** | `lifecycle-actions.ts` `openPreparedFrameOperationAction` → `changeStatus` revalidiert nur die neue ID; `settleStartConflicts` (`frame-operation-lifecycle.ts`) ändert aber Fahrzeuge, Einsätze und Einteilungen im anderen Rahmeneinsatz. Dort bleibt das Fahrzeug sichtbar bis zur nächsten Änderung. |
| 4 | Abschluss trotz ausstehender Offline-Einträge | **D** | Spez. 21: abgewiesen, rot, „Text kopieren“. Der Server weiß nichts von Geräten mit Warteschlange; der Abschlussdialog warnt nicht. Fachlich berechtigte Kritik. |
| 5 | Offline-Eintrag landet im falschen ETB | **B** | Warteschlange hängt an `frameOperationId` (`JournalPanel`), das Ziel entscheidet erst beim Senden `lageansicht.tsx` (`single ? addIncidentEntryAction : addJournalEntryAction`). Nach „Zum Rahmeneinsatz erweitern“ geht der Eintrag ins Rahmen-ETB statt in E 1. |

### Weitere

| Fund | Urteil | Befund |
|------|--------|--------|
| Abgleich nur im geöffneten ETB | **B** | `useOfflineJournal` synchronisiert nur seine `journalId`, nur solange die Lageansicht offen ist. |
| Abgewiesene nie wieder versucht | **B** | `syncQueue` überspringt `error`. Betrifft vor allem „offline von X geschrieben, als X anmelden“: Meldet X sich später an, passiert nichts. (Abmelden löscht die Warteschlange mit Rückfrage, `confirmLogout`.) |
| Besatzung geht automatisch mit | **D/T** | Mitnehmen ist entschieden (Andreas 09.12.), aber der Dialog sagt es nicht (`FrameOperationLifecycleActions.tsx`, nur „übernehmen / nicht einplanen“). |
| Status ändert sich während des Dialogs | **T** | Neue Konflikte lehnt der Server ab („fehlt die Entscheidung“). Ändert sich aber Status oder Einsatz desselben Fahrzeugs, wird still übernommen (`returnToPoolLocked`). |
| Archivempfänger vom letzten Versand | **B** | `archiveMailPreset` belegt mit den Empfängern des letzten Versands vor, gleich welcher Rahmeneinsatz. |
| Abgeschlossener zeigt ETB-Formular | **B** | `SituationWorkspace`: `JournalPanel readOnly={planned}`, nicht bei `closed`. Server lehnt ab. |
| Meldung bei fehlgeschlagenem Patientenarchiv | **B** | `createArchiveAction` meldet für jeden Fehler `ARCHIVE_FAILED` („Archiv-PDF ließ sich nicht erzeugen“), auch wenn nur ein Patienten-PDF/A scheiterte. |

### Datenschutz

| Fund | Urteil | Befund |
|------|--------|--------|
| README-Bild mit Patientin im ETB | **B** | `docs/screenshots/lagekarte-etb.png` (#3 „Patientin mit Kreislaufproblemen am Markt“). Bild ist ohnehin veraltet (MapTiler). Testdaten `scripts/dev/dev-seed.ts`: Einsatz „Kreislaufprobleme“ (Stichwort, vertretbar). |
| Hinweis am ETB-Feld fehlt | **B** | Kein Hinweis „keine Patientendaten“. |
| Datenschutzerklärung ohne Offline-Speicher | **B** | `src/app/datenschutz/page.tsx` erwähnt Warteschlange und Lageansicht im Browser nicht. |
| Keine Löschfrist für Rahmeneinsätze | **D** | So in der Erklärung („ohne automatische Löschfrist“). Frage an den DSB. |
| 2FA widersprüchlich | **B** | README (Tabelle `PATIENT_DATABASE_URL`, Abschnitt „jedes Konto braucht einen zweiten Faktor“) sagt Pflicht für alle; Spez. 24 und der Code (`StepUp`) nehmen eingeteilte Helfer aus. |
| Spez. 20 offene Fragen vs. Erklärung | **T** | Spez. 20 hat fachlich alles entschieden, offen sind nur Rechtsfragen beim DSB; der Statustext sollte das klar sagen. |

### Architektur

| Fund | Urteil | Befund |
|------|--------|--------|
| Voller Neuladen bei jeder Änderung | **B** | SSE sagt nur „changed“, Client macht `router.refresh()` (gebündelt auf 600 ms). Ob das bei 20 Plätzen und 30 Fahrzeugen mit Ortung trägt, ist **ungemessen**. |
| Archivabfrage je Rahmeneinsatz in der Übersicht | **B** | `src/app/rahmeneinsaetze/page.tsx`: `getArchiveInfo` je Rahmeneinsatz. Bei heutigen Mengen unkritisch. |
| Eine Serverinstanz | **D** | Bewusst (ein Server, Event-Bus an `globalThis`). Kein Handlungsbedarf, solange es einen Server gibt. |
| Große Dateien | **B** | Zahlen stimmen (`frame-operation-vehicles.ts` 1.197, `SituationWorkspace.tsx` 934, README 1.041, 96 Migrationen). `IncidentPanel.tsx` gibt es unter dem Namen nicht mehr. |

### Zusätzlicher Fund

- Fahrzeugübernahme prüft das Recht nur im neuen Rahmeneinsatz. Wer dort führt, holt Fahrzeuge aus einem fremden laufenden Rahmeneinsatz heraus, ohne dort Rechte zu haben. Siehe Frage 6.

## Vorschlag: PRs in dieser Reihenfolge

**PR 1 `fix/offline-etb`** (Funde 1, 5, Abgleich, Abgewiesene, Formular) – keine Migration
1. Speichern auf dem Gerät scheitert → Fehler statt „wartet“: Der Text bleibt im Feld, rote Meldung „Weder gesendet noch auf dem Gerät gespeichert. Text bleibt stehen, bitte auf Papier sichern.“
2. Jeder wartende Eintrag trägt sein **Ziel fest** (Rahmen-ETB oder Einsatz-ID) ab der Erfassung; eine Action nimmt Ziel + Rahmeneinsatz.
3. Abgleich **für alle** wartenden Einträge des Geräts aus jeder Lageansicht (gleich welches Rahmeneinsatzes), nicht nur im offenen ETB.
4. Abweisungen unterscheiden: „falscher Name“ wird neu versucht, sobald der richtige Name angemeldet ist; „abgeschlossen“ bleibt endgültig (siehe PR 4).
5. Im Offline-Hinweis „Alle wartenden Einträge kopieren“ (Text mit Gerätezeit, Name, Von/An) als Rückfall.
6. Abgeschlossener Rahmeneinsatz: ETB nur lesen.

**PR 2 `fix/lage-aktualitaet`** (Fund 2 + Datenstand) – keine Migration
1. Service Worker: Ablegen getrennt vom Laden; scheitert es, trotzdem die frische Antwort (Seiten, Kacheln, Programmdateien).
2. Beim ersten Verbinden der Live-Verbindung immer einmal neu laden.
3. Dauerhaft im Kopf der Lageansicht „Stand 14:32“ (Zeit des letzten Ladens), grau wenn live, orange wenn getrennt oder älter als 1 min ohne Verbindung. Ersetzt den heutigen Offline-Knopf nicht, ergänzt ihn.

**PR 3 `fix/fahrzeug-uebernahme`** (Fund 3, Dialog, Status) – keine Migration
1. „Dienst eröffnen“ meldet die Änderung an **alle** betroffenen Rahmeneinsätze.
2. Dialog nennt die Besatzung, die mitgeht („mit 1/1/2: Müller, Schulz …“).
3. Der Dialog schickt den gesehenen Stand (Status, Einsatz) mit; hat er sich geändert, lehnt der Server ab: „Lage hat sich geändert, bitte neu prüfen“, und der Dialog lädt neu.

**PR 4 `fix/abschluss`** (Fund 4, Archivversand, Fehlermeldung) – Migration nur bei Variante B
1. Abschluss und Offline-Nachträge: siehe Frage 1.
2. Archivversand: Empfänger **nicht** vorbelegen, nur als Vorschläge.
3. Getrennte Meldungen für Archiv-PDF und Patienten-PDF/A.

**PR 5 `docs/datenschutz-hinweise`**
1. Dezenter Dauerhinweis unter dem ETB-Feld: „Keine Patientendaten – dafür das Patientenprotokoll.“
2. Neue Screenshots ohne Patientenbezug, Testdaten prüfen.
3. Datenschutzerklärung: Abschnitt „Speicher im Browser“ (Warteschlange, Lageansicht, Kacheln; Abmelden löscht).
4. README 2FA an Spez. 24 angleichen; Status in Spez. 20 „fachlich entschieden, Rechtsfragen beim DSB“.

**PR 6 `test/browser-mehrbenutzer`**
- Playwright-Tests gegen den Produktions-Build in CI: Offline schreiben → online → angekommen; zwei Browser gleichzeitig (Übernahme, Abschluss mit wartendem Gerät); Speicher voll simuliert.
- Umgesetzt in `e2e/` (`npm run e2e`, Schritt in `check.yml` nach dem Build): eigene Datenbank `einsatz_e2e` auf dem Test-Postgres, Testkonten wie `npm run dev:seed`, Anmeldung einmal über die Login-Seite. Fünf Fälle: offline geschrieben und beim anderen Platz angekommen (genau einmal), Speicher voll, Eintrag live beim anderen Platz, Übernahme beim „Dienst eröffnen“ live im abgebenden Rahmeneinsatz, Abschluss mit wartendem Gerät (Hinweis im Dialog, Eintrag kommt als Nachtrag).
- Beobachtet: „Live“ steht beim Laden schon da, bevor der Live-Strom offen ist (1–3 s). Der Abschlussdialog nennt ein Gerät erst, wenn der Server das Ende seiner Verbindung bemerkt hat; bei einem Netzausfall ohne sauberes Trennen kann das dauern. Beides bleibt ein Hinweis, kein Fehler im Ablauf.

**PR 7 `test/lasttest`**
- Skript gegen den Testserver: 20 Live-Verbindungen, 30 Ortungen alle 10 s, 1.000 ETB-Einträge, 100 Einsätze. Misst Antwortzeit des Neuladens und CPU. Erst danach entscheiden, ob gezielte Teilaktualisierung nötig ist.

**Danach (nicht in dieser Phase):** Aufteilen großer Dateien nur dort, wo ein Fix ohnehin hineingeht; README aufteilen (Betrieb / Entwicklung / Anwender); Kurzanleitung Helfer/EL (steht schon als Prio 9). Komfortwünsche aus dem Review (Tastaturkürzel, Übergabemodus, Wiedervorlagen, Übung auf allen Seiten) kommen ins Backlog.

**Abschluss der Phase:** Vollübung wie im Review beschrieben (2 Plätze, 20 Nutzer, 15 min Internetausfall, Serverneustart, Abschluss mit Archivkontrolle), danach Abgleich Handlung ↔ Dokumentation.

## Entscheidungen (Andreas, 19.12.2026: alle wie empfohlen)

1. **Offline-Einträge nach dem Abschluss.**
   A) Wie heute, nur Hinweis im Abschlussdialog („Geräte, die offline waren, vorher abgleichen“) und: der Server merkt sich, welche Lageansichten in den letzten 30 min die Verbindung verloren haben, und nennt sie im Dialog.
   B) Zusätzlich **Nachtrag nach Abschluss**: Ein Offline-Eintrag, der vor dem Abschluss erfasst wurde, wird bis 24 h danach noch angenommen, steht als „nach Abschluss nachgetragen“ im ETB, und das Archiv bekommt eine zweite Fassung (die erste bleibt).
   C) Zweistufiger Abschluss („Abschluss vorbereiten“, später „endgültig“).
   **Empfehlung: A + B.** A verhindert den Normalfall, B fängt den Rest revisionssicher. C kostet jeden Abschluss einen zweiten Schritt.
2. **„Stand hh:mm“ dauerhaft** auch auf Dashboard, Bereitstellungsraum und Mein Dienst? **Empfehlung:** ja, gleiche Komponente, aber in PR 2 erst Lageansicht.
3. **Freigabe-Bremse:** Keine neuen Funktionen bis PR 1–4 gemergt und die Vollübung gelaufen ist? **Empfehlung:** ja; PR 5–7 dürfen parallel laufen.
4. **Lasttest:** gegen den Testserver oder eine Kopie von einsatz-1 (gleicher Typ, eine Stunde)? **Empfehlung:** kurzlebige Kopie, damit der Betrieb unberührt bleibt.
5. **Löschfrist Rahmeneinsätze:** Vorschlag an den DSB 10 Jahre wie Patientenprotokolle, oder kürzer (z. B. 3 Jahre ETB, Uploads 1 Jahr)? **Empfehlung:** Andreas klärt mit dem DSB; wir bauen danach eine Admin-Einstellung mit automatischer Löschung.
6. **Übernahme aus fremdem Rahmeneinsatz:** Reicht das Recht im neuen Rahmeneinsatz, oder braucht es auch Führung im alten (bzw. Admin)? **Empfehlung:** Führungsassistenz darf es nur, wenn sie auch im alten eingeteilt ist; Führung und Admin wie heute. Der ETB-Eintrag im alten sagt heute nur „RTW 1 herausgelöst“; er sollte das Ziel nennen („an „Weinfest“ übergeben“).

## Zweites Review (19.12.2026, Stand 395ff62)

Bestätigt und behoben in `fix/nachtrag-archiv-abgleich`:
- Zwei Nachträge während der Archiverzeugung: Die zweite Erzeugung nahm die Fassung der ersten, obwohl ihr der zweite Nachtrag fehlte. Jetzt wird eine Fassung, die mehr enthält, die nächste, und die Erzeugung wiederholt sich (bis dreimal), solange noch ein Nachtrag fehlt.
- Führungsassistenz nach dem Abschluss: Die Einteilung endet, die Lageansicht ist zu; wartende Einträge gehen jetzt auch von „Mein Dienst“ aus nach (Browsertest mit Helferkonto).
- Erfassungszeit eines Eintrags ist der Moment des Absendens, nicht das Ende der 10 s Wartezeit.
- Ein Archiv, dem ein Nachtrag fehlt, geht nicht per E-Mail hinaus; die Lageansicht sagt beim Download „ohne letzten Nachtrag“.
- Abschlussdialog und README nennen den Nachtrag bis 24 h; Meldung bei fehlenden Patienten-PDF/A verweist auf „PDF/A erzeugen“ in der Ablage.

In `fix/live-und-uebernahme`: „Live“ erst mit offener Verbindung, sichtbarer Stand; Fahrzeugübernahme prüft den gesehenen Stand unter der Sperre.

Bewusst offen: Einträge aus Fassungen vor PR 1 ohne Ziel (Übergang, vor dem Update abgleichen); eine echte Abgleich-Übersicht je Arbeitsplatz statt des 30-min-Hinweises (mittelfristig); Lasttest mit mehreren schreibenden Plätzen.

## Drittes Review (20.12.2026, Stand 942e480)

Alle Funde bestätigt. Behoben in `fix/archiv-fassung-und-offline`:
- Versand: PDF, Fassung und „veraltet“ kommen aus einer Abfrage; vorher konnte Fassung 1 hinausgehen, während Fassung 2 geprüft wurde. Dateiname und Versandprotokoll nennen die Fassung.
- Offline-Abgleich je ETB getrennt; ein wiederholt technisch scheiternder Eintrag „hängt“ und hält andere nicht auf (Spezifikation 21).
- „Mein Dienst“ zeigt eigene abgewiesene Einträge mit Zeit, ETB, Grund, „Text kopieren“ und „Verwerfen“ nach Bestätigung.

In `fix/review-3-kleinigkeiten`: veraltetes Archiv auch in der Übersicht der Rahmeneinsätze gekennzeichnet, Fehlermeldung bei „Archiv erzeugen“, Widersprüche in Spez. 11/27 bereinigt, Lasttest mit mehreren schreibenden Arbeitsplätzen, Checkliste für die Abnahmeübung (`docs/abnahmeuebung.md`).

Nicht mehr in dieser Phase (Review: keine weiteren Korrekturschleifen, erst Übung): Aktualitätsanzeige auf allen Oberflächen, Kurzanleitung, Übergabe bei Personalwechsel, Tastatur, Wiedervorlagen, Aufteilung großer Komponenten.
