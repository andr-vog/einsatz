# 22 UHS-Modul mit Bereichen

**Status:** Entwurf, offene Fragen unten (Dezember 2026).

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
- `patient.record_placements`: Protokoll, Bereich (NULL = Eingang), seit, bis, durch (Name, Gerät). Nur anhängen wie `record_holders`; liegt im Schema `patient`, weil die Zuordnung eines Patienten zu „Behandlung liegend“ schon eine Aussage über ihn ist. Der Zähler für das Lagebild läuft über eine `SECURITY DEFINER`-Funktion, die nur Zahlen je Bereich liefert.
- `patient.record_announcements` (oder Teil des Fahrzeug-Vorhabens): Protokoll, Ziel-UHS, Fahrzeug, angekündigt um, erledigt um.
- Migrationen: ab **081** (080 belegt das Fahrzeug-Vorhaben).
- Schnittstelle zum Fahrzeug-Vorhaben: Dessen Abschlussdialog ruft `finishRecord(…, { handOverTo: stationId })`, das intern `handOverRecord` nutzt (neue Zeile in `record_holders`, Protokoll bleibt offen). Das UHS-Modul legt bei jeder Übergabe an eine Stelle der Art `uhs` eine `record_placements`-Zeile mit Bereich NULL (Eingang) an. Das Fahrzeug eines Helfergeräts steht in `patient_devices.frame_operation_vehicle_id`.

### Etappen

1. Bereiche (Admin-Vorlage, je UHS pflegen) und Belegungstafel mit Eingang, Verlegen, Aufnehmen.
2. Lagebild: Zahlen im Reiter „Stellen“, Mobilansicht, Kartenzeichen; Archiv-Kennzahlen.
3. Ankündigung aus dem Fahrzeug (abhängig vom Fahrzeug-Vorhaben).

## Offene Fragen (mit Empfehlung)

1. **Woher kommen die Bereiche?** a) feste Liste, b) **Standardvorlage im Admin, je UHS anpassbar** (empfohlen), c) je UHS immer von Hand.
2. **Plätze:** a) **nur Zahl je Bereich („3/4“)** (empfohlen, einfach), b) einzelne benannte Plätze (Liege 1–4) mit Zuordnung des Patienten zu einem Platz.
3. **Wer pflegt die Bereiche?** a) nur Führung/Admin, b) **auch das UHS-Gerät (UHS-Leitung vor Ort)** (empfohlen).
4. **Was zeigt die Karte eines Patienten auf der Tafel?** a) **nur P-Nummer, Verweildauer, Protokollart; Rest im Protokoll** (empfohlen, das Tablet steht oft offen), b) dazu Name/Alter und Verdachtsdiagnose.
5. **Sichtungskategorie:** a) **Bereiche bekommen nur eine Farbe, keine Logik** (empfohlen), b) Sichtungskategorie (SK I–III) als Feld im Protokoll mit eigener Anzeige auf der Tafel (zieht Teil von „Sichtung und MANV“ aus Spez. 20 „Später“ vor).
6. **Lagebild für Führung und Mobilansicht:** a) **Zahlen je UHS und Bereich, live** (empfohlen), b) nur Gesamtzahl je UHS wie heute.
7. **Ankündigung durch das Fahrzeug:** a) **ja, als Etappe 3** (empfohlen), b) nicht nötig, Patient erscheint erst bei Übergabe.
8. **Verlegungen im ETB?** a) **nein, nur im Patientenprotokoll** (empfohlen, ETB ohne Gesundheitsbezug), b) ja, „P 12 in UHS 1 verlegt“.
9. **Personal je Bereich** (wer arbeitet wo)? a) **nein, Stärke bleibt je UHS** (empfohlen), b) Helfer je Bereich einteilen.
10. **Später, nicht jetzt:** Material-/Verbrauchserfassung je UHS, Wartezeit-Alarm, Bettenübersicht Krankenhäuser. Einverstanden?

## Akzeptanzkriterien (vorläufig)

- Eine UHS bekommt beim Anlegen die Standardbereiche; die UHS-Leitung benennt sie am Tablet um, legt einen an und stillgelegt einen, alles im technischen Protokoll.
- Ein per Fahrzeug an die UHS übergebener Patient erscheint im Eingang, wird in „Behandlung liegend“ gelegt und später verlegt; die Tafel zeigt Belegung und Verweildauer, die Verlegungen stehen im Protokoll und im PDF/A.
- Die Führung sieht im Hauptfenster und mobil je UHS die Zahlen, aber keine Patientendaten; ein Ansichtslink zeigt keine Belegung.
- Ein UHS-Gerät sieht nur seine UHS; serverseitig geprüft.
