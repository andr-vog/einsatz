# Feature: Patientenprotokoll

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Begriffe: siehe `UBIQUITOUS_LANGUAGE.md` (Rahmeneinsatz, Einsatz, Stelle, Mitarbeit, Raumkonto, technisches Einsatzprotokoll). Felder und gemeinsames Datenmodell: siehe Anhang `20-patientenprotokoll-feldliste.md`. Bezug: Spezifikation 04 (Helfer-Zugang, zurückgestellt), 08 (Patienten- und Betroffenenzähler), 11 (Archiv), 19 (Raumkonto als Muster).

**Stand:** in vier Etappen umgesetzt (05.12.2026, siehe „Stand der Umsetzung“); die fachlichen Fragen sind entschieden. Offen sind nur die Rechtsfragen beim Datenschutzbeauftragten (Voraussetzung 1). Die Datenschutzerklärung (Abschnitt 14) beschreibt die Regelungen schon so, wie sie gebaut sind; sie ist der Entwurf, den der DSB prüft. Bis er zugestimmt hat, keine echten Patientendaten erfassen.

## Ziel

Patienten werden digital mit einem Protokoll erfasst, statt auf dem Papierformular. Am intensivsten wird das in der **UHS** gebraucht, wo ein Patient über längere Zeit versorgt und an den Rettungsdienst übergeben wird. Grundsätzlich soll aber **jeder eingeteilte Helfer** für sich Protokolle schreiben können, z. B. eine San-Streife an der Strecke. Führung und ELW lesen live mit, damit sie z. B. den Patienten im Krankenhaus anmelden können.

## Ausgangslage

### Wunsch (Andreas, 04.12.2026)

- Hauptnutzung in der UHS; daneben schreibt jeder eingeteilte Helfer eigene Protokolle.
- **Die UHS braucht den längeren Zugriff.** Eine Versorgung mit der vollständigen Versorgungskette kann 2 bis 3 Stunden dauern, manchmal länger. Eine feste Zeitgrenze je Protokoll gibt es deshalb nicht.
- Der ursprüngliche Wunsch „nach Ende des Rahmeneinsatzes kein Zugriff mehr“ ist durch die Entscheidung vom 05.12.2026 ersetzt (Aufbewahrung 10 Jahre, siehe unten).

### Wunsch der Zugführung (02.12.2026)

- Ein gemeinsames Datenmodell, zwei **Eingabemasken**: nach dem DRK-Patientenprotokoll (2006) und nach dem SANprotokoll (2026), damit Helfer in der gewohnten Reihenfolge erfassen.
- Standard-Maske je Nutzer bzw. Gerät; Umschalten jederzeit, auch mitten im Protokoll, ohne Werteverlust.
- Felder ohne Gegenstück in der anderen Maske stehen dort in einem Zusatzbereich. Nicht eindeutig umrechenbare Werte (z. B. „getrübt“ → WASB A oder S) werden als „bitte ergänzen“ markiert.

Mit der Vorlage vom 05.12.2026 gehen diese beiden Masken in **konfigurierbaren Protokollvorlagen** auf (siehe „Protokollarten und Vorlagen“); 2006 und 2026 werden als mitgelieferte Vorlagen vorgeschlagen.

### Vorlage (Andreas, 05.12.2026)

Andreas hat Bildschirmfotos einer bestehenden Sanitätsdienst-App als Vorlage geschickt: „So kann ich mir das vorstellen. Felder im Admin konfigurierbar.“ Die Felder sind im Anhang als Quelle **C** erfasst. Kernpunkte:

- Mehrere **Protokollarten**: Einfaches Ereignis, Kleines Protokoll, Verzichtserklärung, Patientenprotokoll.
- Gegliedert in Abschnitte; strukturierte Erfassung mit großen Auswahlknöpfen statt Freitext: **xABCDE** (je Buchstabe Beurteilung, Messwerte, Maßnahmen; mehrere Zeitpunkte), **SAMPLER** mit **OPQRST**, Befunde/Verdachtsdiagnose, Messwerte als Tabelle über die Zeit, Maßnahmen mit Zeit, **NACA-Score**, Körperskizze, Zeiten der Einsatzabwicklung, Übergabe und Entlassung, Verweigerungserklärung, Wertsachen.
- Zeitfelder mit Knopf „jetzt“, Personalfelder mit Auswahl aus dem Personal, Ortsfelder mit Standort.
- Digitale Unterschriften von Patient und Personal.
- Kennzeichen „Erhöhte Vertraulichkeit“.
- PDF-Ansicht des Protokolls.
- Die Felder sind in den Einstellungen konfigurierbar.

### Entscheidungen (Andreas, 05.12.2026)

1. **Aufbewahrung:** Protokolle werden **10 Jahre revisionssicher** aufbewahrt. Nach Ende des Rahmeneinsatzes bleibt der Zugriff möglich, aber nur lesend und nur für **Admin und Führung**.
2. **Informationsblatt** zum Datenschutz: vorerst weglassen.
3. **Eingeteilte Helfer** melden sich mit einem persönlichen Gerät per QR-Code nach dem Muster des Raumkontos an. „Eingeteilt“ ist, wer von der UHS oder der Führung einen Code bekommen hat. Spezifikation 04 bleibt zurückgestellt.
4. **Führung und ELW lesen das Protokoll live mit**, mit Inhalten (z. B. für die Anmeldung im Krankenhaus).
5. **Zugriff eines Helfers** endet 20 Minuten nach Übergabe oder Abschluss seines Protokolls. Die UHS behält den Zugriff bis zum Ende des Rahmeneinsatzes.
6. **Unterschriften** digital am Gerät.
7. **Übergabe an den Rettungsdienst:** Anzeige am Gerät, dazu optional ein Ausdruck; Papier bleibt Rückfall.
8. **ETB:** Aufnahme und Übergabe mit Protokollnummer, ohne Namen und ohne Gesundheitsdaten.
9. **Patientenzähler (08):** Der Handzähler an der Station bleibt, weil er auch Betroffene und Fälle ohne Protokoll zählt; offene Protokolle erscheinen in der Übersicht zusätzlich als eigene Zahl.
10. **Rückfall auf Papier:** Papierprotokolle werden nachträglich erfasst und als „nacherfasst“ gekennzeichnet.
11. **Verschlüsselung:** ein Schlüssel je Rahmeneinsatz, getrennt von der Datenbank, nach 10 Jahren vernichtet.
12. **Lesezugriffs-Protokoll** einschließlich Mitlesen der Führung, 10 Jahre aufbewahrt.
13. **Revisionssicher:** abgeschlossene Protokolle unveränderbar, Korrektur nur als Nachtrag, automatisches Löschen nach 10 Jahren, Auskunft durch Admin oder Führung.
14. **Rechte** wie unter „Wer sieht was“; Admins sehen Inhalte erst nach Ende des Rahmeneinsatzes.
15. **Eigenes Schema mit eigener Datenbankrolle.**
16. **UHS-Tablet:** PIN-Bildschirmsperre und Name je Eintrag.
17. **Ortssuche** in Patientenfeldern gesperrt; nur Gerätestandort und Freitext.
18. **Zwei-Faktor** Pflicht für Admin, Führung und alle Konten mit Zugriff auf Protokolle. Ausnahme (Andreas, 06.12.2026, Spez. 24): Helfer, die auf ein Fahrzeug oder einen Trupp oder als UHS-Helfer eingeteilt sind, legen Protokolle auch ohne zweiten Faktor an, weil ihr Lesezugriff eng begrenzt ist und mit der Einteilung endet; die UHS-Leitung braucht ihn weiter.
19. **Ablage:** Bei Ende des Rahmeneinsatzes entsteht je Protokoll zusätzlich ein PDF/A mit Unterschriften, das Andreas bzw. der Kreisverband revisionssicher außerhalb der Anwendung ablegt. Die Anwendung behält die Daten ebenfalls 10 Jahre.
20. **Protokollarten:** alle vier (Einfaches Ereignis, Kleines Protokoll, Verzichtserklärung, Patientenprotokoll).
21. **Konfigurierbar** wie unter „Protokollarten und Vorlagen“: fester Feldkatalog plus eigene einfache Felder, Fachbausteine fest, Vorlagen versioniert, anwendungsweit gepflegt und je Rahmeneinsatz ausgewählt; die Masken 2006/2026 werden mitgelieferte Vorlagen.
22. **Foto-Upload:** vorerst nicht; als spätere Ausbaustufe vorgemerkt (siehe „Später“).
23. **Kein Teilen** des PDF per E-Mail oder QR-Code; nur Anzeige und Ausdruck am Gerät.
24. **Keine Offline-Erfassung;** keine Gesundheitsdaten auf dem Gerät, Rückfall ist Papier mit Nacherfassung.
25. **Erhöhte Vertraulichkeit:** Name und Anschrift sehen nur die versorgende Stelle und die Führung, nicht das ELW-Personal mit Rolle Mitarbeit; im Ausdruck unverändert.
26. **Verwendetes Material:** vorerst Freitext.
27. **Einwilligung zur Weitergabe und Patientenaufklärung:** als konfigurierbare Felder möglich, Text vom DSB; vorerst nicht in den mitgelieferten Vorlagen.
28. **Zeiten der Einsatzabwicklung und Einsatzinformationen:** aus dem verknüpften Einsatz übernehmen, wo vorhanden, sonst im Protokoll erfassen.

## Begriffe (Vorschlag)

- **Patientenprotokoll**: die Dokumentation eines Patientenkontakts in einem Rahmeneinsatz, von der Aufnahme bis zu Übergabe, Entlassung oder Verzicht. Laufende Nummer je Rahmeneinsatz („P 12“), analog zu „E 3“.
- **Protokollart**: Einfaches Ereignis, Kleines Protokoll, Verzichtserklärung oder Patientenprotokoll. Alle teilen dieselbe laufende Nummer.
- **Protokollvorlage**: legt für eine Protokollart fest, welche Abschnitte und Felder in welcher Reihenfolge, mit welcher Beschriftung und welchen Auswahlwerten erscheinen. Wird vom Admin gepflegt.
- **UHS**: eine Stelle der Art `uhs` (gibt es seit Spezifikation 19 Schritt 2).
- **Übergabe**: das Protokoll wechselt innerhalb des Rahmeneinsatzes in die Verantwortung einer anderen Stelle oder eines anderen Helfers, z. B. Streife → UHS. Die Übergabe an den Rettungsdienst ist dagegen ein Abschluss des Protokolls.
- **Nachtrag**: Ergänzung oder Korrektur an einem abgeschlossenen Protokoll; das Protokoll selbst bleibt unverändert.

Die Begriffe kommen bei der Umsetzung in `UBIQUITOUS_LANGUAGE.md`.

## Anforderungen

### Wer schreibt

- In der **UHS**: alle, die dort eingesetzt sind. Das kann ein angemeldeter Nutzer sein (Admin, Führung, Mitarbeit mit Zuweisung) oder ein Gerät der UHS ohne eigenes Konto, angemeldet per QR-Code nach dem Muster des Raumkontos (Spezifikation 19). Ein solches **UHS-Gerät** sieht nur seine UHS und deren Protokolle.
- **Eingeteilte Helfer** außerhalb der UHS schreiben eigene Protokolle auf einem persönlichen Gerät, angemeldet per QR-Code, den die UHS oder die Führung ausgibt (Entscheidung 3). Das Helfergerät sieht nur die eigenen Protokolle.
- Urheber jeder Erfassung und Änderung wird festgehalten: Nutzername bzw. Stelle und Gerät (wie beim Raumkonto), als Momentaufnahme.

### Wer sieht was

- Ein Helfer sieht nur die Protokolle, die er angelegt hat oder die ihm übergeben wurden, bis 20 Minuten nach Übergabe oder Abschluss (Entscheidung 5).
- Eine UHS sieht die Protokolle, die bei ihr angelegt oder an sie übergeben wurden, bis zum Ende des Rahmeneinsatzes.
- **Führung und ELW** sehen alle Protokolle des Rahmeneinsatzes mit Inhalten und live aktualisiert, nur lesend (Entscheidung 4). Jeder dieser Lesezugriffe wird protokolliert (Voraussetzung 4).
- Nach Ende des Rahmeneinsatzes lesen nur **Admin und Führung**, niemand schreibt mehr (Entscheidung 1).
- Nie sichtbar in Ansichtslinks, in der Lagekarte und im Raumkonto eines Bereitstellungsraums.

### Zugriffsdauer

- Anlegen und Bearbeiten nur in einem aktiven Rahmeneinsatz.
- **Keine feste Zeitgrenze je Protokoll.** Ein Protokoll bleibt offen, bis es abgeschlossen wird (Übergabe an den Rettungsdienst, Entlassung, Verzicht). Eine Versorgung von mehreren Stunden darf nicht an einem Ablauf scheitern.
- Mit dem **Abschluss des Rahmeneinsatzes** werden alle offenen Protokolle schreibgeschützt, alle UHS- und Helfergeräte abgemeldet; lesen können danach nur Admin und Führung.
- UHS-Geräte bleiben angemeldet, bis sie abgemeldet werden, der Rahmeneinsatz endet oder sie wie Raumgeräte zu lange unbenutzt waren; die Bildschirmsperre greift viel früher (siehe Voraussetzung 5).
- In der **Vorbereitung** (Spezifikation 15) sind Protokolle gesperrt, wie ETB und Stärke.

### Aufbewahrung

- Protokolle werden **10 Jahre** ab Ende des Rahmeneinsatzes **revisionssicher** aufbewahrt: nichts wird geändert oder gelöscht, jede Ergänzung ist ein Nachtrag mit Urheber und Zeit.
- Nach Ablauf der Frist werden die Protokolle gelöscht, einschließlich Änderungsverlauf; Sicherungen über die Schlüsselvernichtung (Voraussetzungen 2 und 7).
- Bei Ende des Rahmeneinsatzes entsteht je Protokoll ein **PDF/A** mit Unterschriften zur revisionssicheren Ablage außerhalb der Anwendung (Entscheidung 19). Es steht nur Admin und Führung zum Herunterladen bereit, nicht im allgemeinen Archiv.

### Protokollarten und Vorlagen

- Vier **Protokollarten** wie in der Vorlage: Einfaches Ereignis (Hilfeleistung ohne Personalien, z. B. Pflaster), Kleines Protokoll, Verzichtserklärung, Patientenprotokoll. Alle vier kommen (Entscheidung 20).
- Der Admin pflegt **Protokollvorlagen** (Entscheidung „Felder im Admin konfigurierbar“). Umfang (Entscheidung 21):
  - Die Felder kommen aus einem festen **Feldkatalog** mit fester Bedeutung (Anhang, gemeinsames Kernmodell). Der Admin wählt aus, ordnet Abschnitte und Felder, ändert Beschriftungen, blendet aus, legt Pflichtfelder fest und ergänzt Auswahlwerte.
  - Zusätzlich eigene Felder der Grundtypen Text, Mehrzeilig, Auswahl, Mehrfachauswahl, Zahl, Zeitpunkt, Ja/Nein und Unterschrift.
  - Fachlogik (xABCDE, SAMPLER/OPQRST, GCS-Summe, NACA, Messwerttabelle, Körperskizze) ist fest eingebaut und als Baustein einfügbar, nicht frei zusammenklickbar.
  - **Erklärungstexte** (Verweigerung, Einwilligung zur Weitergabe, Patientenaufklärung) sind vom Admin änderbar. Mitgeliefert werden eigene Standardtexte, nicht wörtlich aus der Vorlage übernommen; der DSB prüft den Wortlaut. Als Organisation nennen sie **„DRK-Kreisverband Ludwigsburg e.V. und seine angeschlossenen Einsatzeinheiten und Ortsvereine“** (Andreas, 05.12.2026), damit sie für alle Einsätze im Landkreis passen. Der Name ist eine Einstellung, die der Admin ändern kann. Der Text gilt als Teil der Vorlagenfassung, damit nach 10 Jahren nachvollziehbar ist, was der Patient unterschrieben hat.
  - **Statistik** je Protokoll: Einsatzart (z. B. Beratung, Betreuung, chirurgischer, internistischer, pädiatrischer Notfall) und Einsatzkriterien (z. B. Alkohol/Drogen, kein Patient aufgefunden, Nachalarm RD/Notarzt, Patient unter 18). Die Werte pflegt der Admin; sie sind Grundlage für eine Auswertung je Rahmeneinsatz ohne Personenbezug.
  - Vorlagen sind **versioniert**: ein Protokoll behält die Fassung der Vorlage, mit der es angelegt wurde, damit es auch nach 10 Jahren unverändert lesbar ist.
  - Die Vorlagen gelten anwendungsweit; je Rahmeneinsatz wird festgelegt, welche Protokollarten angeboten werden.
  - Mitgeliefert werden Vorlagen nach dem Patientenprotokoll 2006 und dem SANprotokoll 2026 sowie eine nach Quelle C. Das Umschalten der Vorlage mitten im Protokoll ist möglich, weil alle auf dem gemeinsamen Kernmodell liegen; Werte ohne Feld in der neuen Vorlage erscheinen in einem Zusatzbereich.

### Erfassung

- Gut bedienbar am Tablet und Smartphone, mit großen Auswahlknöpfen statt Freitext, wo es geht (wie in der Vorlage). Pflichtangaben auf das Nötigste beschränken; ein Protokoll lässt sich ohne Namen anlegen, wenn der Patient unbekannt ist.
- Zeitfelder mit Knopf „jetzt“; Personalfelder mit Auswahl aus dem eingesetzten Personal (Freitext möglich); Ortsfelder mit dem Gerätestandort, ohne Dienste Dritter (Voraussetzung 9).
- xABCDE-Beurteilung mehrfach je Protokoll, jeweils mit Zeitpunkt (Verlauf).
- Messwerte als Tabelle: Spalten sind Zeitpunkte (per „+“ mit aktueller Zeit, Werte einer xABCDE-Beurteilung in deren Spalte), Zeilen die üblichen Messwerte und im Protokoll frei ergänzbare weitere Zeilen.
- Messwerte, Maßnahmen und Nachforderungen als Zeitreihe bzw. Ereignisliste mit Zeitstempel, vorbelegt mit „jetzt“, nachträglich änderbar (solange das Protokoll offen ist).
- **Unterschriften** digital am Gerät: Patient (Aufklärung, Verzicht), Personal, Übernahme durch den Transport. Die Unterschrift wird als Bild fest im Protokoll gespeichert, mit Zeit und Urheber des Geräts (Entscheidung 6).
- Optional Verknüpfung mit einem **Einsatz** (z. B. verletzter Läufer „E 3“, Patient kommt danach in die UHS) und mit eingesetzten Fahrzeugen für Nachforderung und Transport.
- **Nacherfassung** von Papierprotokollen: als „nacherfasst“ gekennzeichnet, Zeiten frei eintragbar, Urheber ist, wer nacherfasst (Entscheidung 10).
- Ansicht und Ausdruck (PDF) eines Protokolls am Gerät für die Übergabe an den Rettungsdienst (Entscheidung 7).

### Änderungen

- Solange ein Protokoll offen ist, werden Werte nie still überschrieben oder gelöscht: jede Änderung behält Urheber, Zeitpunkt und den vorherigen Wert und ist im Verlauf des Protokolls sichtbar (wie die Fassungen eines ETB-Eintrags).
- Ein abgeschlossenes Protokoll ist unveränderbar; Korrekturen nur als **Nachtrag**. Ein versehentlich angelegtes wird als „ohne Patientenkontakt“ abgeschlossen, nicht gelöscht.

### Versorgungskette

- Ein Protokoll kann innerhalb des Rahmeneinsatzes übergeben werden (Streife → UHS, UHS → andere UHS). Die übernehmende Stelle bzw. der übernehmende Helfer führt dasselbe Protokoll weiter; was vorher erfasst wurde, bleibt mit Urheber erhalten.
- Übergabe an den Rettungsdienst (Funkrufname, Ziel, Zeit) schließt das Protokoll ab.

### ETB und Protokolle

- Das ETB enthält **keine Gesundheitsdaten und keine Namen**, nur Aufnahme und Übergabe mit Protokollnummer, z. B. „P 12 in UHS 1 aufgenommen“, „P 12 an RTW 1/83-1 übergeben“ (Entscheidung 8).
- Ins technische Einsatzprotokoll: Anlegen, Übergabe, Abschluss eines Protokolls, An- und Abmeldung von UHS- und Helfergeräten. Keine Inhalte.

## Datenmodell (Skizze)

- `patient_records`: Rahmeneinsatz, laufende Nummer, Protokollart, Vorlage mit Fassung, Stelle (UHS) bzw. verantwortlicher Helfer, optional Einsatz, Status (offen, abgeschlossen), Abschlussart, nacherfasst, angelegt von/um, zuletzt geändert. Nicht löschbar bis Fristende.
- Werte nach dem Kernmodell im Anhang: Personendaten, Befunde, Verletzungen, Maßnahmen, Messungen, Nachforderungen, Abschluss, Verzicht, Unterschriften; Zeitreihen und Ereignislisten als eigene Tabellen mit Zeitstempel. Eigene Felder aus Vorlagen als Wert mit Feldkennung.
- `patient_record_templates`: Protokollart, Fassung, Abschnitte und Felder (Katalogfeld oder eigenes Feld, Beschriftung, Reihenfolge, Pflicht, Auswahlwerte). Eine veröffentlichte Fassung ist unveränderbar.
- Änderungsverlauf je Wert und Nachträge mit Urheber und Zeitpunkt.
- UHS- und Helfergeräte nach dem Muster von `room_devices`, ggf. dieselbe Tabelle mit der Art der Stelle.
- Eigenes Schema mit eigener Rolle und Feldverschlüsselung, siehe Voraussetzungen 2 und 3.

## Sicherheit und Datenschutz

- Gesundheitsdaten sind besondere Kategorien personenbezogener Daten (Art. 9 DSGVO). Die Rechtsfragen klärt der Datenschutzbeauftragte (Voraussetzung 1).
- Jede Action und Route prüft serverseitig Rahmeneinsatz, Status, Stelle bzw. Helfer und Protokoll, nicht nur die Oberfläche.
- Antworten mit `Cache-Control: no-store`; kein Service Worker, kein `localStorage`, keine Offline-Daten auf dem Gerät (Entscheidung 24).
- Keine Protokollinhalte in Logs, im Systemprotokoll, im technischen Einsatzprotokoll, im ETB, in Ansichtslinks oder in Live-Updates an Unbeteiligte.
- Das allgemeine PDF/A-Archiv (Spezifikation 11) enthält keine Protokolle, weil jeder, der im Rahmeneinsatz mitarbeiten darf, es herunterladen kann.
- Datenschutzerklärung um das Patientenprotokoll ergänzen.

## Voraussetzungen vor dem Bau (Security-Audit, Dezember 2026)

Technische Seite; die Rechtsfragen klärt der Datenschutzbeauftragte. Erst wenn diese Punkte erfüllt sind, beginnt Schritt 2. Die Punkte 2 bis 10 sind mit den Entscheidungen 11 bis 18 vom 05.12.2026 bestätigt.

1. **Verantwortlicher und Grundlage.** Die Datenschutzerklärung nennt heute eine Privatperson und schließt Gesundheitsdaten ausdrücklich aus. Zu klären: verantwortliche Stelle, Grundlage nach Art. 9 DSGVO, Verzeichnis der Verarbeitungstätigkeiten, voraussichtlich eine Datenschutz-Folgenabschätzung (Art. 35), ein Auftragsverarbeitungsvertrag mit dem Hoster, der Gesundheitsdaten abdeckt, und die Information des Patienten (Informationsblatt vorerst weggelassen, Entscheidung 2).
2. **Verschlüsselung im Ruhezustand.** Heute sind nur TOTP-Geheimnisse verschlüsselt. Nötig: Feldverschlüsselung der Protokollinhalte mit eigenem Schlüssel, Schlüsselkennung und Rotation. Ein Schlüssel je Rahmeneinsatz, getrennt von der Datenbank gelagert und **nach Ablauf der 10 Jahre** vernichtet; damit sind auch alte Sicherungen unlesbar. Dazu verschlüsselte Sicherungen im Werkzeug selbst und TLS zur Datenbank als Pflicht, nicht nur als Warnung.
3. **Getrennte Datenbankrolle.** Patiententabellen in einem eigenen Schema mit eigener Rolle, die nur das Patientenmodul nutzt; die allgemeine Laufzeitrolle kommt nicht an sie heran.
4. **Protokoll der Lesezugriffe.** Jeder Lesezugriff auf ein Protokoll wird festgehalten (wer, welches Gerät, wann, welches Protokoll), auch das Mitlesen der Führung, unveränderbar wie das Systemprotokoll, ohne Inhalte und so lange aufbewahrt wie die Protokolle.
5. **Personenbezug auf geteilten Geräten.** Ein UHS-Tablet braucht eine Bildschirmsperre mit PIN und eine Namensangabe je Eintrag. Die Sitzung darf lang leben, die Sperre nicht. Gerätenummer im Urheber und Leerlaufgrenze wie beim Raumgerät.
6. **Rechte je Protokoll.** Rechte je Stelle und Helfer statt nur der Zugehörigkeit zum Rahmeneinsatz, wie unter „Wer sieht was“. Admins sehen Inhalte erst nach Ende des Rahmeneinsatzes (Entscheidung 1), jeder Zugriff protokolliert.
7. **Löschkonzept.** Die Anwendung ist auf „nichts löschbar“ gebaut, und Sicherungen behalten Daten weiter. Frist 10 Jahre ab Ende des Rahmeneinsatzes, danach automatisches Löschen einschließlich Änderungsverlauf und Sicherungen (über Punkt 2). Auskunft an Patienten durch Admin oder Führung; Berichtigung nur als Nachtrag.
8. **Ende des Schreibzugriffs in der Datenbank.** „Nach Abschluss kein Schreiben“ und „danach nur Admin und Führung lesen“ gelten in der Datenbank, nicht nur in der App; ein abgeschlossener Rahmeneinsatz lässt sich nicht wieder öffnen.
9. **Kein Abfluss an Dritte.** Fundort und Adresse eines Patienten gehen nicht an Photon, What3Words oder die Kachelserver. Die Ortssuche in Patientenfeldern ist gesperrt oder läuft über einen selbst betriebenen Dienst; der Gerätestandort als Koordinate ist erlaubt.
10. **Verfügbarkeit und Anmeldung.** Die Anmeldung darf sich von außen weder blockieren noch erschöpfen lassen (Audit-Funde M1 und M2). Zwei-Faktor ist Pflicht für Konten mit Zugriff auf Patientenprotokolle, also auch für Admin und Führung.

## Stand der Umsetzung

Umsetzung in vier Etappen (Andreas, 05.12.2026): 1. Unterbau, 2. Feldkatalog und Vorlagen im Admin, 3. Erfassung am Gerät, 4. Abschluss mit PDF/A, Aufbewahrung und Löschen. Alle vier sind umgesetzt.

**Etappe 1, Unterbau** (Migrationen 063 bis 065):

- Voraussetzung 3: Schema `patient` mit eigener Rolle (`PATIENT_DATABASE_URL`); die Laufzeit-Rolle kommt nicht heran, die Patientenrolle darf nicht löschen. Ohne `PATIENT_DATABASE_URL` ist das Patientenprotokoll aus.
- Voraussetzung 2: Verschlüsselung mit einem Schlüssel je Rahmeneinsatz (AES-256-GCM, Version für die Rotation). Die Schlüssel liegen als Dateien im eigenen Volume `PATIENT_KEY_DIR`, mit `AUTH_ENCRYPTION_KEY` umhüllt (Entscheidung Andreas, 05.12.2026: Dateien statt Datenbank oder Schlüsseldienst). Mit Patientenprotokoll ist TLS zur Datenbank in Produktion Pflicht. Verschlüsselte Sicherungen im Werkzeug selbst kamen gleich danach (Schlüssel aus `AUTH_ENCRYPTION_KEY` abgeleitet; ältere unverschlüsselte Sicherungen bleiben lesbar). Das Volume `PATIENT_KEY_DIR` wird getrennt von der Datenbank gesichert.
- Voraussetzung 4: Lesezugriffs-Protokoll `patient.read_log`, nur anhängen.
- Voraussetzung 8: Nach Abschluss des Rahmeneinsatzes verweigert die Datenbank neue und geänderte Protokolle.
- Voraussetzung 10 und Entscheidung 18: Mit Patientenprotokoll gilt der zweite Faktor für alle Rollen; jede Sitzung hält fest, ob sie mit zweitem Faktor entstand.

**Etappe 2, Feldkatalog und Vorlagen im Admin** (Migration 066):

- Fester **Feldkatalog** (`src/patient-records/field-catalog.ts`): Katalogfelder mit festem Schlüssel, unter dem ihr Wert im Protokoll liegt, gruppiert nach Personalien, Einsatzinformationen, Zeiten, Befund, Übergabe und Entlassung, Verzicht, Unterschriften des Personals und Weitere; dazu feste **Bausteine** (Körperskizze, xABCDE, SAMPLER, Messwerte, Maßnahmen, Verweigerung, Einwilligung, Aufklärung). Kein what3words-Feld (Voraussetzung 9). Schlüssel bleiben für immer; neue Felder kommen nur dazu.
- **Mitgelieferte Vorlagen** für alle vier Protokollarten nach Andreas' Vorlage vom 05.12.2026 (Quelle C; Andreas, 05.12.2026: „als hinterlegter Standard die Felder von der Vorlage nehmen“). Nicht übernommen: Foto-Upload (Entscheidung 22), Einwilligung und Aufklärung (Entscheidung 27, als Baustein einfügbar). Die Masken 2006 und 2026 kommen vorerst nicht als eigene Vorlagen mit; ihre Felder deckt der Katalog ab (siehe „Später“).
- Je Protokollart **eine Vorlage** mit Entwurf. Der Admin wählt Felder aus dem Katalog, fügt Bausteine und eigene Felder (Text, Mehrzeilig, Auswahl, Mehrfachauswahl, Zahl, Zeitpunkt, Ja/Nein, Unterschrift) ein, ordnet Abschnitte und Felder, benennt um, markiert Pflichtfelder und ergänzt Auswahlwerte. Mitgelieferte Auswahlwerte bleiben; feste Listen wie der NACA-Score und die Statistik lassen sich in der Vorlage nicht ergänzen. Der Server prüft jeden Entwurf (`assertTemplateContent`).
- **Veröffentlichen** macht den Entwurf zur nächsten **Fassung**; Fassungen sind auch in der Datenbank unveränderbar. Eine Fassung hält neben dem Inhalt die Erklärungstexte mit eingesetzter Organisation und die Statistikwerte fest, die sie nutzt. Ändern sich Organisation, ein Erklärungstext oder die Statistikwerte, entsteht für jede betroffene Vorlage automatisch eine neue Fassung mit dem bisher veröffentlichten Inhalt; ein offener Entwurf bleibt Entwurf.
- **Erklärungstexte** (Verweigerung, Einwilligung zur Weitergabe, Patientenaufklärung) mit Fassung, Platzhalter `{Organisation}`; eigene Standardtexte, Wortlaut vom DSB zu prüfen. **Organisation** und **Statistikwerte** (Einsatzart, Einsatzkriterien) sind anwendungsweite Einstellungen. Jede Änderung steht im Systemprotokoll.
- Admin-Seite „Patientenprotokoll“ (`/admin/patientenprotokoll`), auch ohne `PATIENT_DATABASE_URL` nutzbar, damit sich Vorlagen vorbereiten lassen.
- Vorlagen liegen in `public` (keine Personendaten). Für Etappe 3: Ein Protokoll verweist auf die Fassung (`patient_record_template_versions.id`), mit der es angelegt wurde; die App liest die Fassung mit `getDb()` und gibt sie dem Patientenmodul mit, die Patientenrolle braucht dafür kein Recht an `public`.

**Etappe 3, Erfassung am Gerät** (Migration 067):

- **UHS-Gerät** und **Helfergerät** melden sich per QR-Code an, nach dem Muster des Raumkontos, ohne eigenes Konto (Cookie nur unter `/patienten`). Den Code für ein UHS-Gerät gibt die Führung je UHS aus, den für ein Helfergerät die Führung oder ein UHS-Gerät (Entscheidung 3: eingeteilt ist, wer einen solchen Code bekam). Die Führung sieht die angemeldeten Geräte und meldet einzelne oder alle einer UHS ab.
- **PIN-Sperre** (Voraussetzung 5): Das UHS-Gerät legt beim Anmelden eine PIN fest und sperrt sich nach 5 Minuten ohne Bedienung oder auf Knopfdruck; Entsperren mit PIN und Namen, wer bedient. Der Name steht an jedem Eintrag bis zur nächsten Sperre. Nach 5 falschen PINs ist das Gerät abgemeldet. Die Sperre gilt auch auf dem Server: Ein gesperrtes Gerät bekommt keine Inhalte.
- **Erfassung** aller vier Protokollarten nach der veröffentlichten Fassung ihrer Vorlage, große Auswahlknöpfe, Bausteine xABCDE (mehrere Beurteilungen mit Zeit, GCS mit Summe), SAMPLER, Messwerttabelle (Spalten mit „+ Messung“, die Messwerte der xABCDE-Beurteilungen als eigene Spalten), Maßnahmen, Körperskizze und Erklärungen mit **Unterschrift am Gerät** (Entscheidung 6, als PNG fest gespeichert). Ortsfelder nehmen Freitext oder den Gerätestandort, ohne Ortssuche bei Dritten (Entscheidung 17). Zeiten des verknüpften Einsatzes werden übernommen, ohne Eingetragenes zu überschreiben. BZ in mg/dl.
- **Werte mit Verlauf**: Jede Änderung ist eine neue verschlüsselte Zeile (`patient.record_values`), nichts wird überschrieben. Jede Änderung nennt den Stand, den das Gerät kannte; hat ein anderes Gerät das Feld inzwischen geändert, lehnt der Server ab, statt still zu überschreiben. Das Gerät speichert kurz nach der Eingabe.
- **Schreiben** darf nur, wer das Protokoll gerade führt: die UHS (jedes ihrer Geräte) oder das Helfergerät. **Übergabe** an eine andere UHS (Übergabe innerhalb der Versorgungskette) ändert, wer führt. Ein Helfer liest seine Protokolle bis 20 Minuten nach Übergabe oder Abschluss, eine UHS jedes, das sie je führte. Angemeldete Nutzer lesen nur: die Führung immer, die Mitarbeit (ELW) während des Einsatzes, ein Admin nach dem Abschluss des Rahmeneinsatzes.
- **Erhöhte Vertraulichkeit**: Name, Anschrift und Telefon sieht die Mitarbeit nicht, nur die versorgende Stelle und die Führung.
- **Abschluss** mit Übergabe an den Rettungsdienst (Funkrufname Pflicht, Transportziel), Entlassung, Verzicht oder ohne Patientenkontakt; Pflichtfelder müssen ausgefüllt sein, außer ohne Patientenkontakt. Danach ist das Protokoll auch in der Datenbank unveränderbar; Korrekturen nur als **Nachtrag** mit Zeit und Urheber.
- **Übergabe-Ansicht** mit Kurzübersicht (Patient, Verdachtsdiagnose, letzte Messwerte, Maßnahmen, NACA) zum Zeigen und Drucken.
- **ETB**: nur Aufnahme und Übergabe, mit Nummer und ohne Namen („P 12 in UHS 1 aufgenommen“, „P 12 an RTW 1/83-1 übergeben“, „P 12 an UHS 2 übergeben“). Entlassung, Verzicht und Abschluss ohne Patientenkontakt stehen nur im technischen Einsatzprotokoll.
- **Mitlesen**: Führung und ELW öffnen die Protokolle über das Menü der Lageansicht („Patientenprotokolle“); Liste und Protokoll aktualisieren sich live. Jeder Aufruf eines Protokolls, auch jede Live-Aktualisierung, steht im Lesezugriffs-Protokoll, mit Nutzer und Browser bzw. Gerät (seit Etappe 4 gleiche Zugriffe einer Minute zusammengefasst).
- Nicht in Etappe 3: PDF/A, Aufbewahrung, Löschen (Etappe 4).

**Etappe 4, Abschluss mit PDF/A, Aufbewahrung und Löschen** (Migration 068):

- **Lesezugriffs-Protokoll** (Andreas, 05.12.2026): Gleiche Lesezugriffe – derselbe Leser vom selben Gerät auf dasselbe Protokoll – innerhalb einer Minute nach dem letzten Eintrag ergeben keinen neuen Eintrag. Beim Mitlesen entsteht so höchstens ein Eintrag je Minute statt einer je Live-Aktualisierung. Das Protokoll bleibt nur anzuhängen.
- **Nach dem Ende** des Rahmeneinsatzes lesen nur Admin und Führung, niemand schreibt (seit Etappe 1 und 3 in App und Datenbank; UHS- und Helfergeräte gelten mit dem Ende als abgemeldet).
- **PDF/A je Protokoll** (Entscheidung 19): Mit dem Abschluss des Rahmeneinsatzes entsteht je Protokoll ein PDF/A-2b mit Kopf (Rahmeneinsatz, Organisation, angelegt, Abschluss oder „bei Ende des Rahmeneinsatzes nicht abgeschlossen“, Einsatz, Vorlagenfassung), allen ausgefüllten Feldern und Bausteinen nach der Vorlagenfassung, Erklärungstexten mit Fassung, Unterschriften als Bild, Versorgungskette, Änderungsverlauf (Bausteine nur als „Baustein geändert“) und Nachträgen. Gespeichert verschlüsselt mit dem Schlüssel des Rahmeneinsatzes, mit SHA-256, in der Datenbank unveränderbar und erst nach dem Ende anzulegen. Das Erzeugen steht nicht im Lesezugriffs-Protokoll, weil dabei niemand liest; das technische Einsatzprotokoll nennt nur die Zahl. Scheitert es, bleibt der Rahmeneinsatz abgeschlossen; „Archiv erzeugen“ oder „PDF/A erzeugen“ in der Ablage holt die fehlenden nach.
- **Ablage**: Auf der Seite „Patientenprotokolle“ sehen Admin und Führung nach dem Ende je Protokoll das PDF/A mit Größe und SHA-256 und laden es einzeln oder alle als ZIP mit `SHA256SUMS.txt` herunter, nur mit zweitem Faktor. Jedes Herunterladen steht im Lesezugriffs-Protokoll.
- **Aufbewahrung und Löschen** (Voraussetzung 7): Beim Start und danach täglich löscht `patient.purge_expired()` alle Protokolle von Rahmeneinsätzen, die seit mehr als 10 Jahren beendet sind, samt Werten, Änderungsverlauf, Versorgungskette, Nachträgen, PDF/A und Lesezugriffs-Protokoll. Die Funktion läuft als Eigentümer; die Rolle des Patientenmoduls darf sie aufrufen, aber selbst weiter nichts löschen, und die Frist steht in der Datenbank. Danach vernichtet die App den Schlüssel des Rahmeneinsatzes, damit sind auch alte Datenbank-Sicherungen unlesbar. Das technische Einsatzprotokoll nennt nur die Zahl. Der Rahmeneinsatz selbst, ETB-Einträge mit Protokollnummer und die Geräte bleiben.
- **Auskunft an Patienten** (Entscheidung 13): Unter „Patientenauskunft“ (Übersicht der Rahmeneinsätze) suchen Admin und Führung mit zweitem Faktor nach Nachname, eingeengt durch Vorname und Geburtsdatum, ohne Groß/klein und Akzente, über alle Rahmeneinsätze; ein Admin nur in beendeten (Entscheidung 14). Die Suchbegriffe gehen nicht in die Adresse; die Suche steht ohne Suchbegriff im Systemprotokoll. Jeder angezeigte Treffer ist ein Lesezugriff. Je Treffer gibt es das Protokoll zum Ansehen und die Auskunft als PDF mit Inhalt und allen Lesezugriffen. Berichtigung bleibt ein Nachtrag.
- Nicht in Etappe 4: Foto-Upload (siehe „Später“); die Rechtsfragen beim DSB (Voraussetzung 1) bleiben offen.

**Konfiguration je Rahmeneinsatz** (Andreas, 05.12.2026; Migration 069):

- Unter „Patientenprotokolle“ des Rahmeneinsatzes stellen Admin und Führung ein, solange er nicht beendet ist: welche **Protokollarten** die UHS- und Helfergeräte anbieten (Standard: alle, mindestens eine bleibt) und welche **eigenen Felder** dazukommen, z. B. „Läufernummer“ bei einem Lauf. Ein ergänztes Feld ist wie ein eigenes Feld einer Vorlage (Typ, Pflicht, Auswahlwerte, Kennung `eigen-re-…`) und gilt für die gewählten Protokollarten.
- Ergänzte Felder stehen im Protokoll vorn in einem eigenen Abschnitt „Angaben zum Rahmeneinsatz“, auch im Ausdruck (selbst entschieden: ein Abschnitt statt Abschnitt und Position je Feld; eine Läufernummer gehört nach vorn).
- Ein Protokoll hält die Ergänzungen fest, mit denen es angelegt wurde (`patient.records.extra_fields`, unveränderbar wie die Vorlagenfassung); eine spätere Änderung der Einstellungen ändert angelegte Protokolle nicht. Eine abgeschaltete Protokollart lehnt der Server beim Anlegen ab.
- Die Einstellungen liegen in `public` (`frame_operation_patient_settings`, ohne Personenbezug); jede Änderung steht im technischen Einsatzprotokoll.

**Helfer über das Fahrzeug** (Andreas, 06.12.2026; Migration 080):

- Wunsch: Ein Helfer soll nicht alle Einsätze sehen. Er ist fest auf einem Fahrzeug eingeteilt und namentlich benannt; wird das Fahrzeug alarmiert, gehört das Protokoll automatisch zu dessen Einsatz.
- Die Führung wählt beim QR-Code für ein Helfergerät das eingesetzte **Fahrzeug** (oder ausdrücklich „ohne Fahrzeug“, etwa für eine Fußstreife); der Helfer nennt bei der Anmeldung wie bisher seinen Namen. Die Zuteilung gilt für die ganze Anmeldung (`patient_devices.frame_operation_vehicle_id`, Fremdschlüssel über Fahrzeug und Rahmeneinsatz). Codes, die eine UHS ausgibt, haben kein Fahrzeug. Gerät, Geräteliste, technisches Protokoll und Versorgungskette nennen das Fahrzeug („Helfer 3 · Max Muster · RTW 1/83-1“, „P 12 von Helfer 3 (RTW 1/83-1) aufgenommen“).
- **Startseite des Helfergeräts**: groß „Patient zu Einsatz erfassen“ mit dem Einsatz, dem das Fahrzeug gerade zugewiesen ist (Nummer, Stichwort, Adresse); ohne Alarmierung ist der Knopf gesperrt und erscheint live, sobald das Fahrzeug einem Einsatz zugewiesen wird. Klein darunter „Patient ohne Einsatz erfassen“. Die Protokollart und „Papierprotokoll nacherfassen“ wählt der Helfer danach. Ein Helfergerät ohne Fahrzeug hat nur „Patient erfassen“ (ohne Einsatz). Das UHS-Gerät bleibt wie bisher.
- Ein Helfergerät **sieht und verknüpft nur den Einsatz seines Fahrzeugs** (auch der Server lehnt jeden anderen ab); ein Helfergerät ohne Fahrzeug keinen. Ein UHS-Gerät verknüpft weiter mit jedem offenen Einsatz. Ein offenes Protokoll bleibt bei seinem Einsatz, auch wenn das Fahrzeug später umdisponiert wird. Selbst entschieden: Protokolle, die schon ohne Einsatz angelegt sind, werden bei einer späteren Alarmierung nicht nachträglich verknüpft.
- **Abschluss**: „Übergabe an UHS 1“ steht als Ende der Versorgung im Abschlussdialog, sobald eine UHS angelegt ist (die bisherige Übergabe innerhalb der Versorgungskette; das Protokoll bleibt offen und die UHS führt es weiter). Danach fragt das Helfergerät „Einsatz auch abschließen?“, wenn sein Fahrzeug diesem Einsatz noch zugewiesen ist, es selbst ein Protokoll dazu geführt hat und kein Protokoll dieses Einsatzes mehr offen bei einem Helfer ist (an eine UHS übergebene zählen nicht). Abschließen ist der gewohnte Einsatzabschluss mit dem Helfer als Urheber; das Fahrzeug kehrt in den Pool zurück. Nicht im Einzeleinsatz (er endet über die Lageführung).
- **Lage**: Offene Protokolle erscheinen in der Einsatzliste als „P 12“ am Einsatz, Patienten ohne Einsatz in einer eigenen Gruppe „Patienten ohne Einsatz“ unter den Einsätzen, mit Nummer, wer führt und seit wann, verlinkt auf die Patientenprotokolle. Nur was auch im ETB steht, keine Inhalte und kein Lesezugriff.
- Für das UHS-Modul: `finishRecord` (Abschluss oder Übergabe an eine UHS) ist der gemeinsame Einstieg; die Übergabe ist das Ereignis, an das die UHS die Aufnahme hängt.

## Offene Fragen

Alle fachlichen Fragen sind entschieden (siehe „Entscheidungen“). Offen sind nur noch die Rechtsfragen beim Datenschutzbeauftragten (Voraussetzung 1).

## Schritte (Vorschlag)

1. Rechtsfragen mit dem Datenschutzbeauftragten klären und die Voraussetzungen vor dem Bau erfüllen; Ergebnis hier eintragen.
2. Datenmodell, Feldkatalog und die Protokollart Patientenprotokoll mit einer fest mitgelieferten Vorlage in der Hauptanwendung, für Nutzer in einer UHS; Mitlesen für Führung und ELW.
3. UHS-Ansicht für Tablet und Smartphone und UHS-Gerät per QR-Code (zieht die geparkte „UHS-Ansicht“ ähnlich der Raumansicht vor), mit PIN-Sperre.
4. Unterschriften, Abschluss, Übergabe an den Rettungsdienst mit Anzeige und Ausdruck.
5. Übergabe innerhalb der Versorgungskette.
6. Vorlagenpflege im Admin, weitere Protokollarten und die mitgelieferten Vorlagen 2006 und 2026.
7. Protokolle eingeteilter Helfer auf persönlichen Geräten.
8. Aufbewahrung, Nachträge, Lesen nach Ende des Rahmeneinsatzes, Löschen nach Frist.

## Akzeptanzkriterien (vorläufig)

- In einer UHS lässt sich ein Protokoll am Tablet anlegen, über mehrere Stunden fortführen und mit Übergabe an den Rettungsdienst abschließen, ohne dass ein Zeitlimit greift.
- Führung und ELW sehen Änderungen eines offenen Protokolls live; jeder Lesezugriff steht im Lesezugriffs-Protokoll.
- Ein Helfer kommt 20 Minuten nach Übergabe oder Abschluss nicht mehr an sein Protokoll.
- Nach Abschluss des Rahmeneinsatzes kann niemand mehr schreiben, UHS- und Helfergeräte sind abgemeldet, und nur Admin und Führung können lesen.
- Ein Helfer bzw. eine UHS kommt serverseitig nur an die eigenen bzw. übergebenen Protokolle, nie an die eines anderen Rahmeneinsatzes.
- Ein Protokoll wird immer mit der Vorlagenfassung angezeigt, mit der es angelegt wurde; eine spätere Änderung der Vorlage ändert es nicht.
- Umschalten der Vorlage verliert keine Werte.
- Jede Änderung ist mit Urheber und Zeitpunkt im Verlauf sichtbar; ein abgeschlossenes Protokoll lässt sich nur per Nachtrag ergänzen.
- Keine Protokollinhalte im ETB, im technischen Einsatzprotokoll, in Ansichtslinks oder im allgemeinen Archiv.
- Tests für Rechte, Isolation zwischen Rahmeneinsätzen und Stellen, Ende des Zugriffs, Übergabe, Änderungsverlauf, Vorlagenfassungen und das `no-store`-Verhalten.

## Später

- **Foto-Upload** (Galerie oder Kamera) im Protokoll, nachziehen nach dem ersten Ausbau (Entscheidung 22). Vorher klären: Fotos sind Gesundheitsdaten, Speicherbedarf über 10 Jahre, Verschlüsselung wie die übrigen Inhalte, keine Metadaten wie Standort im Bild, nicht im Ausdruck für den Rettungsdienst ohne Zustimmung.
- Materialliste je Einsatz mit Suche statt Freitext für verwendetes Material (Entscheidung 26), wie in der Vorlage.
- Auswertung der Statistik über mehrere Rahmeneinsätze.
- Mehrere Vorlagen je Protokollart (z. B. die Masken 2006 und 2026) mit Umschalten im Protokoll, falls sich die eine Vorlage nach Quelle C im Betrieb nicht bewährt.

## Nicht in diesem Schritt

- Sichtung und MANV-Registrierung.
- Schnittstellen zum Rettungsdienst oder zu Fremdsystemen.
- Vorbelegung von Helfernamen aus dem HiOrg-Server.
