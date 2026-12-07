# 22 UHS-Modul mit Bereichen

**Status:** entschieden (Andreas, 06.12.2026: alle Fragen wie empfohlen). Etappen 1 bis 3 umgesetzt (Migrationen 081 und 083); dazu „Aufnehmen aus der Übergabe“ (siehe „Nach Etappe 3“).

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Begriffe: siehe `UBIQUITOUS_LANGUAGE.md` (Rahmeneinsatz, Stelle, UHS, UHS-Gerät, Patientenprotokoll, Übergabe). Bezug: Spezifikation 19 (Stellenart `uhs`, Raumansicht als Muster), 20 (Patientenprotokoll, UHS-Geräte, Versorgungskette), 18 (Reiter „Stellen“).

## Ziel

Eine UHS (Unfallhilfsstelle) ist heute eine Stelle mit Stärke und Geräten, die Patientenprotokolle führen. Was fehlt, ist der **Überblick in der UHS selbst**: Welche Patienten sind da, in welchem Bereich (Sichtung, Behandlung liegend, Beobachtung, Warten auf Abtransport …), wie lange schon, und wo ist noch Platz? Das UHS-Modul gibt der UHS-Leitung dafür eine **Belegungstafel** am Tablet und der Einsatzleitung die **Zahlen** dazu, ohne Gesundheitsdaten.

## Begriffe (neu)

- **UHS-Bereich** (`UhsSection`): ein benannter Teil einer UHS, z. B. „Sichtung“, „Behandlung liegend“, „Beobachtung“, „Abtransport“; mit optionaler Zahl an **Plätzen** und optionaler Farbe. In der UHS-Ansicht heißt er nur „Bereich“. Nicht zu verwechseln mit einem **Bereich** auf der Lagekarte (Geometrie) und einem **Abschnitt** (Gruppe von Einsätzen).
- **Belegung**: ein offenes Patientenprotokoll, das die UHS führt, liegt in genau einem UHS-Bereich oder noch in keinem („Eingang“).
- **Verlegung**: Wechsel eines Patienten von einem UHS-Bereich in einen anderen.
- **Ankündigung**: Ein Fahrzeug oder Helfer meldet der UHS einen Patienten, der gleich kommt (Patientennummer, Eintreffen ca., ohne Gesundheitsdaten).

## Abgrenzung

- Die UHS bleibt eine **Stelle** der Art `uhs` (Spez. 19). Kein neues Objekt im Rahmeneinsatz.
- Das Patientenprotokoll (Spez. 20) bleibt, wie es ist. Das Modul ordnet Protokolle nur Bereichen zu und zeigt sie an.
- Erfassung über das Fahrzeug und der Abschluss „Übergabe an UHS“ kommen aus dem parallelen Vorhaben „Patienten über das Fahrzeug erfassen“. Dieses Modul nimmt die Übergabe auf der UHS-Seite entgegen.

## Vorschlag

### Bereiche verwalten

- Je UHS eine Liste von Bereichen: Name (eindeutig je UHS), Reihenfolge, Plätze (optional, ganze Zahl ≥ 1), Farbe (optional). Nicht löschbar, nur **stilllegen** (taucht nicht mehr zur Auswahl auf, Verlauf bleibt).
- Beim Anlegen einer UHS kommen die Bereiche aus einer **Standardvorlage im Admin** (Vorschlag: Sichtung, Behandlung liegend, Behandlung sitzend, Beobachtung, Abtransport). Danach je UHS anpassbar, solange der Rahmeneinsatz läuft, auch in der Vorbereitung.
- Pflegen dürfen Admin, Führung und ein entsperrtes UHS-Gerät dieser UHS (Name des Bedieners als Urheber). Jede Änderung steht im technischen Einsatzprotokoll.

### Belegungstafel (UHS-Ansicht)

- In `/patienten` auf dem UHS-Gerät und für Führung/ELW unter dem Rahmeneinsatz: oben **Angekündigt** und **Eingang**, darunter je Bereich eine Spalte (Tablet quer) bzw. ein aufklappbarer Block (Smartphone).
- Kopf je Bereich: „Behandlung liegend · 3/4“; voll wird rot markiert, gesperrt wird nicht.
- Je Patient eine Karte: **P 12**, Verweildauer in der UHS und im Bereich, Protokollart; Name und Kurzbefund erst beim Öffnen des Protokolls.
- **Verlegen** per Ziehen (Tablet) oder Auswahl (Smartphone). **Aufnehmen** legt ein neues Protokoll direkt in einem Bereich an (Selbstvorsteller).
- **Abschluss** aus der Karte heraus wie bisher (Übergabe an Rettungsdienst, an andere UHS, Entlassung …); der Patient verlässt die Tafel.

### Patientenfluss

1. **Ankündigung** (aus dem Fahrzeug): erscheint unter „Angekündigt“ mit Fahrzeug und Zeit.
2. **Übergabe an UHS** (Abschluss im Fahrzeug, siehe paralleles Vorhaben): Die UHS führt das Protokoll ab jetzt (bestehender Mechanismus `record_holders`); es erscheint unter „Eingang“, bis jemand es einem Bereich zuweist.
3. **Verlegungen** innerhalb der UHS mit Zeitstempel und Bediener.
4. **Verlassen** der UHS durch Abschluss oder Übergabe an eine andere UHS (landet dort im Eingang).

### Lagebild außerhalb der UHS

- Reiter „Stellen“ im Hauptfenster, Mobilansicht und Kartenzeichen der UHS zeigen **nur Zahlen**: „UHS 1 · 7 Patienten · 2 angekündigt · frei: liegend 1, sitzend 4“. Keine Namen, keine Befunde, keine Patientennummern in Ansichtslinks.
- Zahlen aktualisieren live über den Event-Bus des Rahmeneinsatzes (nur „Belegung geändert“, ohne Inhalt).

### ETB und Protokolle

- ETB: unverändert nur Aufnahme und Übergabe mit Nummer („P 12 in UHS 1 aufgenommen“). **Verlegungen nicht ins ETB.**
- Verlegungen stehen im Verlauf des Patientenprotokolls (und damit im PDF/A je Protokoll): „10:42 Sichtung → Behandlung liegend (M. Muster, UHS-Gerät 2)“.
- Technisches Einsatzprotokoll: Bereiche angelegt, geändert, stillgelegt.
- Rahmen-Archiv (PDF/A): je UHS die Bereiche und Kennzahlen (Patienten gesamt, höchste Belegung je Bereich), keine Patientendaten.

### Datenmodell (Skizze)

- `public.uhs_sections`: Stelle, Name, Position, Plätze, Farbe, stillgelegt am/von, angelegt von/um. Keine Gesundheitsdaten.
- `public.uhs_section_templates`: Standardvorlage im Admin.
- `patient.record_placements`: Protokoll, Bereich (NULL = Eingang), seit, bis, durch (Name, Gerät). Nur anhängen wie `record_holders`; liegt im Schema `patient`, weil die Zuordnung eines Patienten zu „Behandlung liegend“ schon eine Aussage über ihn ist. Den „Eingang“ speichert niemand: Ein offenes Protokoll, das eine UHS führt und seit der Übernahme keine Belegung dort hat, steht im Eingang. Die Zahlen für das Lagebild zählt die Verbindung des Patientenmoduls, ohne Nummern oder Inhalte herauszugeben.
- `patient.record_announcements` (oder Teil des Fahrzeug-Vorhabens): Protokoll, Ziel-UHS, Fahrzeug, angekündigt um, erledigt um.
- Migrationen: ab **081** (080 belegt das Fahrzeug-Vorhaben).
- Schnittstelle zum Fahrzeug-Vorhaben: Dessen Abschlussdialog ruft `finishRecord(…, { handOverTo: stationId })`, das intern `handOverRecord` nutzt (neue Zeile in `record_holders`, Protokoll bleibt offen). Das UHS-Modul braucht dafür keinen Haken: Der übergebene Patient steht von selbst im Eingang der UHS. Das Fahrzeug eines Helfergeräts steht in `patient_devices.frame_operation_vehicle_id`.

### Etappen

1. Bereiche (Admin-Vorlage, je UHS pflegen) und Belegungstafel mit Eingang, Verlegen, Aufnehmen.
2. Lagebild: Zahlen im Reiter „Stellen“, Mobilansicht, Kartenzeichen; Archiv-Kennzahlen.
   Umgesetzt ohne Migration: Die Zahlen zählt der Server beim Lesen (kein Lesezugriff); das Kartenzeichen zeigt sie nur im Hauptfenster, nicht im Ansichtslink. Das Archiv nennt je UHS Patienten gesamt und je Bereich Plätze und höchste Belegung (stillgelegte nur, wenn belegt). Der ETB-Zwischenstand bleibt ohne UHS-Zahlen. Die Bereiche eines Patienten stehen in „Geführt von“ und als „Bereiche der UHS“ im PDF/A seines Protokolls; eine Belegung endet mit Verlegung, Übergabe oder Abschluss.
3. Ankündigung aus dem Fahrzeug (abhängig vom Fahrzeug-Vorhaben).
   Umgesetzt mit Migration 083 (082 belegt das Dashboard): `patient.record_announcements` (nur anhängen, Zurückziehen setzt `withdrawn_at`). Ankündigen darf nur ein Helfergerät, das das offene Protokoll führt, mit Eintreffen in 5–30 min oder ohne Zeit; eine neue Ankündigung ersetzt die alte. Sie gilt, bis das Protokoll übergeben oder abgeschlossen ist; das ergibt sich beim Lesen. Die Belegungstafel zeigt „Angekündigt“ nur, wenn jemand angekündigt ist, ohne Link aufs Protokoll (die UHS liest es erst nach der Übergabe). Die Zahlen im Lagebild nennen „2 angekündigt“. Kein ETB-Eintrag.
   Dazu (Andreas, 06.12.2026: „Theoretisch kann auch eine EL einen Einsatz an UHS verweisen … beides offen halten und den Einsatz mit ‚an UHS übergeben‘ beenden“): Beim Abschluss eines Einsatzes wählt die Einsatzleitung „An UHS 1 übergeben“. Der Einsatz bekommt `handed_to_station_id` und die Fahrzeuge, das ETB sagt „Einsatz 3 an UHS 1 übergeben und abgeschlossen: …“. Die UHS sieht ihn unter „Angekündigt“ (E 3, Titel, Fahrzeuge, Zeit) und markiert ihn als erledigt. Wiederöffnen hebt die Übergabe auf.

### Nach Etappe 3 (07.12.2026)

- **Aufnehmen aus der Übergabe:** Die Karte eines an die UHS übergebenen Einsatzes („E 3“ unter „Angekündigt“) hat den Knopf **„Aufnehmen“**. Er legt ein Protokoll an, das mit diesem Einsatz verknüpft ist (Nummer, Stichwort, Adresse vorbelegt, obwohl der Einsatz schon abgeschlossen ist), legt es in den Eingang und markiert die Übergabe als erledigt. „Erledigt“ ohne Aufnahme bleibt für den Fall, dass niemand kommt. Kommen aus einem Einsatz mehrere Patienten, legt die UHS die weiteren ohne Verknüpfung an. Verknüpfen kann eine UHS nur mit einem Einsatz, der an sie übergeben und noch nicht erledigt ist.
- **Ohne Netz:** Tafel und Protokolle gehen nur online (keine Gesundheitsdaten auf dem Gerät). Rückfall auf Papier und Nacherfassung („nacherfasst“) stehen im README unter „Betrieb in der UHS“.

## Später

- **Sichtungskategorie und PAK-Nummer für den MANV:** Für den Sanitätsdienst bleibt es bei „keine Sichtungskategorie“ (Entscheidung 5). Beim MANV arbeitet die Einsatzeinheit aber am Behandlungsplatz, und dort zählt die Lage nach SK I–III (rot, gelb, grün, dazu blau/schwarz) und der Nummer der Patientenanhängekarte. Vorgemerkt: SK als optionales Feld im Protokoll, Zahlen je SK im Lagebild und die PAK-Nummer als zweites Kennzeichen neben „P 12“. Erst angehen, wenn ein Behandlungsplatz mit der App betrieben werden soll.

## Entscheidungen (06.12.2026)

Alle Fragen wie empfohlen:

1. Bereiche kommen aus einer **Standardvorlage im Admin** und sind je UHS anpassbar.
2. **Plätze nur als Zahl** je Bereich („3/4“), keine einzelnen Liegen.
3. Bereiche pflegen Admin, Führung **und das entsperrte UHS-Gerät** (UHS-Leitung vor Ort).
4. Eine Patientenkarte auf der Tafel zeigt **nur P-Nummer, Verweildauer und Protokollart**; Name und Befund erst im Protokoll.
5. Bereiche haben **nur eine Farbe, keine Logik**; keine Sichtungskategorie.
6. Lagebild für Führung und Mobilansicht: **Zahlen je UHS und Bereich, live**.
7. **Ankündigung** durch das Fahrzeug kommt als Etappe 3.
8. Verlegungen **nicht ins ETB**, nur ins Patientenprotokoll.
9. **Kein Personal je Bereich**; Stärke bleibt je UHS.
10. Material-/Verbrauchserfassung, Wartezeit-Alarm und Klinikbetten **später**.

## Akzeptanzkriterien

- Eine UHS bekommt beim Anlegen die Standardbereiche; die UHS-Leitung benennt sie am Tablet um, legt einen an und stillgelegt einen, alles im technischen Protokoll.
- Ein per Fahrzeug an die UHS übergebener Patient erscheint im Eingang, wird in „Behandlung liegend“ gelegt und später verlegt; die Tafel zeigt Belegung und Verweildauer, die Verlegungen stehen im Protokoll und im PDF/A.
- Die Führung sieht im Hauptfenster und mobil je UHS die Zahlen, aber keine Patientendaten; ein Ansichtslink zeigt keine Belegung.
- Ein UHS-Gerät sieht nur seine UHS; serverseitig geprüft.
