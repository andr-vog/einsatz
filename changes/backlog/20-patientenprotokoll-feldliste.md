# Anhang zu 20: Patientenprotokoll – Feldliste & gemeinsames Datenmodell

Quellen:
- **A** = DRK „Patientenprotokoll“, Stand 07/2006, Art.-Nr. 410200 (2 Seiten)
- **B** = DRK „SANprotokoll“, © 2026, Art.-Nr. 03738 (1 Seite, nur als Bild vorliegend)
- **C** = Vorlage von Andreas vom 05.12.2026: Bildschirmfotos einer bestehenden Sanitätsdienst-App (Protokollart „Patientenprotokoll“ und weitere). Liegt nicht im Repository.

## Legende Datentypen

| Typ | Bedeutung |
|---|---|
| `text` | Freitext einzeilig |
| `memo` | Freitext mehrzeilig |
| `date` / `time` / `datetime` | Datum / Uhrzeit |
| `bool` | einzelnes Häkchen |
| `enum` | genau ein Wert aus Liste (Einfachauswahl) |
| `set` | mehrere Werte aus Liste (Mehrfachauswahl) |
| `int` / `dec` | Zahl / Dezimalzahl |
| `sig` | Unterschrift |
| `ref:X` | Verweis auf Entität X |
| `series` | Zeitreihe (mehrere Messzeitpunkte) |
| `bodymap` | Körperskizze mit Markierungen |

Positionsangabe: `S<Seite>-<Spalte L/R/G=ganze Breite>-<Blocknr.>.<Feldnr.>`, Lesereihenfolge von oben nach unten, innerhalb eines Blocks von links nach rechts.

---

## A – Patientenprotokoll 2006

### S1-G-01 Kopf / Einsatzstelle
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 01.1 | Art der Einsatzstelle | enum | SAN-Wache, Hilfsstelle, MoSan-Team |
| 01.2 | Datum | date | Kammfeld TT.MM.JJ |
| 01.3 | Kreisverband | text | |
| 01.4 | Ort | text | |
| 01.5 | Uhrzeit von/bis | time ×2 | |
| 01.6 | Ortsverein / Bereitschaft | text | |
| 01.7 | Veranstaltung | text | |
| 01.8 | lfd. Nr. | text | Protokollnummer |

### S1-L-02 Patient
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 02.1 | Name | text | |
| 02.2 | geb. am | date | |
| 02.3 | Vorname | text | |
| 02.4 | Geschlecht | enum | männl., weibl. |
| 02.5 | Straße | text | |
| 02.6 | PLZ | text | |
| 02.7 | Wohnort | text | |
| 02.8 | Telefon | text | |
| 02.9 | Telefon gehört zu | enum | Patient, Familie, Freunde, Eltern |
| 02.10 | ggf. Fundort | memo | Mittelspalte |

### S1-R-03 Der Hilfsstelle zugeführt durch
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 03.1 | Zuführung | set | Polizei, RTW/KTW, San-Team, Security, Angehörige, Selbst, Passanten, Sonstiges |
| 03.2 | Kennung Polizei / RTW-KTW / San-Team | text ×3 | Kammfeld je Zeile (Funkrufname) |
| 03.3 | Sonstiges | text | |

### S1-L-04 Notfallsituation
| 04.1 | Notfallsituation | memo | |
|---|---|---|---|

### S1-R-05 Verletzung
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 05.1 | keine | bool | |
| 05.2 | Verletzungsart | set | Prellung/Fraktur, Wunde/Verletzung, Verbrennung, Inhalationstrauma, Elektrounfall, Sonstiges |
| 05.3 | Matrix Region × Merkmal | set je Region | Regionen: Schädel-Hirn, Gesicht, HWS, Brustkorb, Bauch, BWS/LWS, Becken, Arme, Beine, Weichteile · Merkmale: offen, geschlossen, leicht, mittel, schwer |
| 05.4 | Körperskizze vorn/hinten | bodymap | |

### S1-L-06 Erkrankung / Vergiftung
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 06.1 | keine | bool | |
| 06.2 | Kategorie | set | Atmung, Herz-Kreislauf, Baucherkrankung, Stoffwechsel, Hitzschlag, Vergiftung, Unterkühlung, Gynäkologie, Geburtshilfe, Hitzeerschöpfung, Kindernotfall, Neurologie, Psychiatrie, alkoholisiert, Schwindel, Übelkeit/Erbrechen, Sonstiges |
| 06.3 | Sonstiges | text | |

### S1-R-07 Maßnahmen
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 07.1 | keine | bool | |
| 07.2 | Maßnahmen | set | stabile Seitenlage, Oberkörperhochlage, Flachlagerung, Schocklagerung, Vakuummatratze, HWS-Stützkragen, Medikamente, Extremitätenschienung, Wundversorgung, EKG-Monitoring, venöser Zugang, Infusion, Atemwege freimachen, Notkompetenzmaßnahmen, Sauerstoffgabe, Intubation, Beatmung, Herzdruckmassage, Erstdefibrillation, Betreuung |
| 07.3 | Sonstiges | text | |

### S1-L-08 Erstbefund
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 08.1 | kein | bool | |
| 08.2 | Bewusstseinslage | enum | orientiert, getrübt, bewusstlos |
| 08.3 | Pupillen re | set | eng/mittel/weit (enum) + entrundet, Lichtreaktion (bool) |
| 08.4 | Pupillen li | set | wie re |
| 08.5 | Schmerzen | enum | keine, mittelstarke, starke |
| 08.6 | Kreislauf | set | Schock, Kreislaufstillstand, Puls regelmäßig, Puls unregelmäßig |
| 08.7 | EKG | enum | Sinusrhythmus, Rhythmusstörung, Kammerflimmern, Asystolie |
| 08.8 | Atmung | set | spontan/frei, Atemnot, Hyperventilation, Atemstillstand |
| 08.9 | Messwerte Erstbefund | int | RR syst., RR diast., Puls, AF, SpO₂, BZ (je 3-stellig) |

### S1-R-09 Ersthelfermaßnahmen
| 09.1 | Ersthelfermaßnahmen | enum (+AED bool) | suffizient, insuffizient, keine · AED |
|---|---|---|---|

### S1-R-10 Ergebnis / Übergabe
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 10.1 | Zustand | enum | verbessert, unverändert, verschlechtert |
| 10.2 | Ergebnis-Flags | set | Trsp. nicht erforderlich, Notarzt nachgefordert, Notarzt abbestellt, Patient lehnt Trsp. ab, Hausarzt/ÄBD informiert, Tod am Notfallort |
| 10.3 | Zeit | time | |
| 10.4 | Übergabe Wertsachen | text | |
| 10.5 | Zeit Wertsachen | time | |

### S1-L-11 Verlaufsdiagramm
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 11.1 | Startzeit | time | |
| 11.2 | Werte Puls / RR / AF | series | Raster +10' bis +100', Skala Puls/RR 20–300, AF 2–30 |
| 11.3 | Ereignisse | series | HLW, In-/Extubation, Beatmung (spontan/assistiert/kontrolliert), Defibrillation, Transport |

### S1-R-12 Bemerkungen
| 12.1 | Bemerkungen | memo | |
|---|---|---|---|

### S1-R-13 Nachforderung / Notruf
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 13.1 | Nachgefordert | set | KTW, RTW, NEF, NAW, RTH, Feuerwehr, Polizei, Sonstiges |
| 13.2 | Zeit | time | |

### S1-R-14 Transport / Übergabe / Entlassung
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 14.1 | Funkruf (Kennung) | text | |
| 14.2 | Zeit | time | |
| 14.3 | Transportmittel RD | enum | RTH, RTW, KTW, Polizei |
| 14.4 | Ziel | text | |
| 14.5 | Entlassung | enum | eigenständig, nach Hause, ÖPNV, Taxi/PKW, Angehörige, zurück zur Veranstaltung, Sonstiges |
| 14.6 | Revers unterschrieben | enum | Ja, Nein |
| 14.7 | Helfer 1 / 2 | text + sig | Name + Unterschrift |

### S2-G-15 Behandlungs-/Transportverweigerung (Rückseite)
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 15.1 | Patient | text | |
| 15.2 | Datum im Text | date | |
| 15.3 | Datum / Uhrzeit | date + time | |
| 15.4 | Unterschrift Patient | sig | Text DE/EN fest |

---

## B – SANprotokoll 2026

### S1-L-01 Personendaten
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 01.1 | Name Patient/-in | text | Name + Vorname in einem Feld |
| 01.2 | Geburtsdatum | date | |
| 01.3 | Straße, Hausnummer | text | |
| 01.4 | Geschlecht | enum | m, w, d |
| 01.5 | PLZ, Ort | text | |
| 01.6 | Land | text | Häkchen „Deutschland“ als Standard |
| 01.7 | Zusätzliche Angaben | memo | Versicherung/Kostenträger, weitere Kontaktdaten |
| 01.8 | DSGVO-Infoblatt ausgehändigt | bool | |

### S1-R-02 Einsatzdaten
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 02.1 | Einsatzbezeichnung | text | |
| 02.2 | ggf. Einsatznummer | text | |
| 02.3 | Datum | date | |
| 02.4 | Aufnahme | time | |
| 02.5 | Übergabe/Entlassung | time | |
| 02.6 | Einsatzort | text | |
| 02.7 | Einsatzkräfte, Qualifikationen | memo | |

### S1-L-03 1. Minute
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 03.1 | Lage, Notfallgeschehen, Auffindesituation, Erscheinungsbild | memo | + Flag „Fortsetzung auf zusätzlichem Protokoll“ |
| 03.2 | Bedrohliche Blutung | bool + set | Druckverband, Notfall-Verbandpäckchen, Tourniquet, Beckenschlinge |
| 03.3 | Blutstillung Zeit | time | |
| 03.4 | Reanimation | bool + set | AED (+ Anzahl Schocks `int`), Beutel-Maske-Beatmung, Beatmung über SGA |
| 03.5 | Reanimation Beginn / Ende | time ×2 | |
| 03.6 | Atemwegssicherung | set | Guedel-Tubus, Wendl-Tubus, Absaugung, Seitenlage |
| 03.7 | Bemerkungen | memo | |

### S1-R-04 Beobachtungen (ABCDE)
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 04.1 | A/B unauffällig | bool | |
| 04.2 | A/B Befunde | set + memo | Zyanose, Atemnot, Schwellung Mund/Rachen, Bolusaspiration, Hyperventilation |
| 04.3 | C unauffällig | bool | |
| 04.4 | Rekap-Zeit > 2 s | enum | ja, nein |
| 04.5 | Puls Qualität | enum + enum | flach/normal/kräftig · regelmäßig/unregelmäßig |
| 04.6 | C Befunde | set + memo | Kreislaufstörung, Brustschmerz, Schockzeichen |
| 04.7 | D unauffällig | bool | |
| 04.8 | WASB | enum | Wach, Ansprache, Schmerzreiz, Bewusstlos |
| 04.9 | FAST | set | Face, Arm, Speech |
| 04.10 | D Befunde | set + memo | Desorientiert, Verdacht auf Vergiftung, Unterzuckerung |
| 04.11 | Blutzucker | int | |
| 04.12 | E unauffällig | bool | |
| 04.13 | Befund Ganzkörperuntersuchung | bool + memo | Verletzungen, DMS |
| 04.14 | Befund SAMPLE | bool + memo | Symptome, Allergien, Medikamente, Patientengeschichte, letzte Nahrung/Ausscheidung, Ereignisse |

### S1-L-05 Messwerte
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 05.1 | Messreihe (5 Spalten) | series | je Spalte: Zeit, AF/min, Puls/min, RR sys/dia, SpO₂ %, Temp. °C |
| 05.2 | Fortsetzung auf zusätzlichem Protokoll | bool | |

### S1-R-06 Maßnahmen
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 06.1 | O₂-Gabe | dec + set | l/min · Rückatmung, mit Maske |
| 06.2 | Lagerung | set | Flachlagerung, Oberkörper-Hochlagerung, Schocklagerung, angezogene Beine, Andere (Skizze) |
| 06.3 | Wärmeerhalt, Wundversorgung/Verband | set | |
| 06.4 | Immobilisation | set | HWS-Stützkragen, Spineboard, Vakuummatratze, Schaufeltrage, Vakuumschiene (Arm/Bein), Alu-Polster-Schiene |
| 06.5 | Freifeld rechts | memo / Skizze | |

### S1-L-07 Nachforderung
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 07.1 | Arbeitsdiagnose / Leitsymptom | text | |
| 07.2 | Nachgefordert bei | enum | Leitstelle, Einsatzleitung, Andere |
| 07.3 | Zeit | time | |
| 07.4 | Nachgeforderte Kräfte | set | Transporttrupp, Rettungsdienst, Notarzt/Notärztin, Polizei, Notfallseelsorge, Andere |

### S1-R-08 Übergabe
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 08.1 | Übergabe an | text | |
| 08.2 | Zeit | time | |
| 08.3 | Transport nach | text | |
| 08.4 | Kein Transport, weil | enum | nicht notwendig, nicht möglich |
| 08.5 | Bemerkung | memo | |
| 08.6 | Zustand | enum | verbessert, unverändert, verschlechtert, verstorben |
| 08.7 | Verantwortliche Einsatzkraft | text | |
| 08.8 | Unterschrift | sig | |

### S1-G-09 Erklärung (Verzicht auf weitere Versorgung)
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 09.1 | Unterzeichnende Person | enum | Patient/-in, Zeuge/Zeugin (bei Unterschriftsverweigerung), Erziehungsberechtigte/beauftragte Person |
| 09.2 | Unterschrift | sig | stellvertretend: + Name und Funktion |

---

## C – Vorlage App (05.12.2026)

Gegliedert in Abschnitte; Auswahlwerte als große Knöpfe, meist mit zusätzlichem Freitext. Positionsangabe hier nur `<Abschnitt>.<Feld>`.

### Protokollarten
| Art | Inhalt |
|---|---|
| Einfaches Ereignis | Behandelnde Person, Zeit-Eintritt, Erhöhte Vertraulichkeit, Ereignis-Text, Foto |
| Kleines Protokoll | Personalien, Angaben zur Betreuung (Behandlungs-Ort, Behandelnde Person, Zeit Eintritt/Entlassung, Entlassung), Art der Verletzung, Art der Hilfeleistung, Datenschutz-Erklärung, Unterschriften, Statistik, Material, Foto |
| Verzichtserklärung | Personalien, Zeit, Beurteilung, Verweigerte Maßnahmen, Unterschrift Patient (mit Aufklärungstext), Unterschrift Betreuung (Personal 1/2) |
| Patientenprotokoll | alle Abschnitte unten |

### C-01 Personalien
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 01.1 | Geschlecht | enum | weiblich, männlich, non-binär, unbekannt |
| 01.2 | Vorname / Nachname | text ×2 | |
| 01.3 | Straße & Nummer, PLZ & Ort | text ×2 | |
| 01.4 | Land | enum | Liste |
| 01.5 | Geburtsdatum | date | |
| 01.6 | Telefon | text | |
| 01.7 | Kontaktangaben von Angehörigen | text | |
| 01.8 | Personalnummer | text | |
| 01.9 | PLS-Nummer | text | Patientenleitsystem |
| 01.10 | Krankenversicherung / -nummer | text ×2 | |
| 01.11 | Erhöhte Vertraulichkeit | bool | |

### C-02 Einsatzinformationen
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 02.1 | Organisation | text | vorbelegt |
| 02.2 | Einsatz / Externe Einsatznummer | text ×2 | |
| 02.3 | Behandelnde Person, Team | ref:Personal ×2 | Auswahl aus Personal |
| 02.4 | Einsatzstichwort, Einsatzmeldung, Meldende Person | text, memo, text | |
| 02.5 | Ereignis-Ort, Einsatzadresse | text ×2 | Ort per Standort |
| 02.6 | Koordinaten Breite/Länge, what3words | dec ×2, text | w3w entfällt (Voraussetzung 9) |
| 02.7 | Behandlungs-Ort | text | Ort per Standort |
| 02.8 | Fahrzeugnummer | enum | Liste |

### C-03 Zeiten
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 03.1 | Ereignis/Alarmierung, Benachrichtigung SanDienst, Ausrücken Trupp, Erstkontakt Patient | datetime ×4 | je Knopf „jetzt“ |
| 03.2 | Alarmierung ext. Einsatzkräfte | datetime + set | RTW, KTW, Notarzt, Polizei, Luftrettung, Feuerwehr + Freitext |
| 03.3 | Eintreffen Einsatzkräfte, Übergabe/Entlassung, Abrücken Einsatzkräfte, Abrücken Trupp, Eintreffen Stützpunkt, Einsatzende | datetime ×6 | |

### C-04 Patient-Skizze
| 04.1 | Körperskizze vorn/hinten | bodymap | |
|---|---|---|---|

### C-05 Notfallsituation
| 05.1 | Notfallsituation (Wo? Wer? Wann? Was? Weiteres?) | memo | |
|---|---|---|---|

### C-06 xABCDE
Mehrere Beurteilungen je Protokoll, je mit Zeitpunkt (Reiter „09:26“, „+“). Je Buchstabe: Beurteilung (set + Freitext), Messwerte, Maßnahmen (set + Freitext); Zusammenfassung je Buchstabe in der Übersicht.

| Pos | Bereich | Beurteilung | Messwerte | Maßnahmen |
|---|---|---|---|---|
| 06.X | Ausblutung | Äußere Blutung: keine, arteriell, venös · Ort: Kopf, Nacken, Thorax, Abdomen, Becken, Oberarm, Unterarm, Oberschenkel, Unterschenkel | – | Druckverband, Beckengurt, Tourniquet |
| 06.A | Atemweg | frei, verlegt | – | manuell ausgeräumt, abgesaugt, Bolus entfernt, Stiff-Neck, Guedel-, Larynx-, Wendl-, Endotrachealtubus |
| 06.B | Atmung | suffizient, Apnoe, Dyspnoe, Tachypnoe/Hyperventilation, Bradypnoe, Schnappatmung · Atemgeräusche: normal, insp./exsp. Stridor · Lunge re/li: normal, nicht belüftet, obstruktiv, Rasselgeräusch | Atemfrequenz, SpO₂, freier Messwert | Sauerstoffgabe, Beatmung, Entlastungspunktion re/li |
| 06.C | Kreislauf | Puls: pulslos, rhythmisch, arrhythmisch, schwach, stark, bradykard, tachykard · Rekap-Zeit < / > 2 s · starke Blutungen (Regionen) · EKG: Sinusrhythmus, Asystolie, PEA, Brady-/Tachykardie, Schrittmacher, Kammerflimmern, Kammertachykardie, Infarkt-EKG, PSVT, AV-Block I/II Wenckebach/II Mobitz/III, Vorhofflimmern, SVES, VES mono-/polymorph | Herzfrequenz, Blutdruck, freier Messwert | Druckverband, Tourniquet, Beckengurt, CPR, Defibrillation |
| 06.D | Bewusstsein | orientiert/desorientiert je örtlich, zeitlich, Person, situativ · somnolent, soporös, bewusstlos · Meningismus · Pupillen re/li: eng, mittel, weit, entrundet, verlangsamt, auf Licht reagierend, fehlt/Prothese · Extremitätenbewegung re/li: Arm/Bein normal, vermindert, fehlt · GCS Augen (4–1), verbal (5–1), motorisch (6–1) · AVPU je Ja/Nein | Blutzucker | Freitext |
| 06.E | Exposure | Haut: blass, feucht, rosig, warm, kalt, zittert, trocken | Temperatur | Wärmeerhalt |

### C-07 Befunde / Verdachtsdiagnose / Differentialdiagnose
| 07.1 | Befunde / Verdachtsdiagnose | memo | |
|---|---|---|---|

### C-08 SAMPLER
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 08.S | Symptome | memo + set | Allg. Unwohlsein, Schmerzen, AZ-Reduktion, Schwindel, Übelkeit, Erbrechen, Schwäche, Temperatur, Dyspnoe; dazu OPQRST: |
| 08.S.O | Onset | set | plötzlich, allmählich, früher schon gleiche Beschwerden |
| 08.S.P | Palliation | set | Ruhigstellung, Extension, Nitro, Sauerstoffgabe, sitzend, liegend |
| 08.S.Q | Quality | set | stechend, drückend, reißend, pulsierend, brennend |
| 08.S.R | Radiation | set | keine, Arm, Nacken, Schulter, Rücken, Abdomen, links, rechts |
| 08.S.S | Severity | enum | 0–10 |
| 08.S.T | Time | set | andauernd + Freitext |
| 08.A | Allergien | memo + set | keine, ASS, Paracetamol, Antibiotika, Opiate, Jod, Latex, Pollen, Insektengifte, Laktose |
| 08.M | Medikamente | memo + set | keine |
| 08.P | Krankheitsgeschichte | memo + set | keine, Diabetes, Epilepsie, zerebrales Ereignis, KHK, Hypertonie, Lungenembolie, Asthma, COPD, Tumorleiden, psychische Erkrankung, Hepatitis, HIV |
| 08.L | Letzte Mahlzeit | memo + set | keine, Morgen, Mittag, Abend |
| 08.E | Ereignis davor | memo | |
| 08.R | Risikofaktoren | memo + set | keine, Nikotin, Alkohol, Übergewicht, Diabetes, Drogen, Schwangerschaft |

### C-09 Messwerte / Überwachung
| 09.1 | Messwerttabelle | series | Spalten = Zeitpunkte, per „+“ neue Spalte mit aktueller Zeit; Werte aus einer xABCDE-Beurteilung erscheinen in deren Spalte („10:37 (ABCDE)“) · Zeilen: AF/min, SpO₂ %, O₂-Zufuhr l/min, HF/min, RR mmHg, BZ mmol/l, Temp. °C, weitere Zeilen mit eigener Bezeichnung im Protokoll hinzufügbar |
|---|---|---|---|

### C-10 Maßnahmen
| 10.1 | Maßnahmenliste | series | Zeit + Maßnahme, beliebig viele |
|---|---|---|---|

### C-11 Datenschutz-Erklärung
| 11.1 | Einwilligung Weitergabe an nachbehandelnde Stelle | enum | Erklärungstext aus den Einstellungen (Organisation, Zweck, Weitergabe, Aufbewahrung 10 Jahre, Widerruf), darunter JA / NEIN |
|---|---|---|---|
| 11.2 | Unterschrift Patient | sig | |
| 11.3 | Patient nicht in der Lage zuzustimmen | bool | |
| 11.4 | Personal 1/2 + Unterschrift | ref:Personal + sig ×2 | |

### C-12 Patientenaufklärung
| 12.1 | Aufklärungstext | Text aus Einstellungen | |
|---|---|---|---|
| 12.2 | Hinweise verstanden | bool | |
| 12.3 | Unterschrift Patient | sig | |

### C-13 Übergabe & Entlassung
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 13.1 | Zustand bei Entlassung | enum | verbessert, unverändert, verschlechtert |
| 13.2 | Entlassung | enum | Liste |
| 13.3 | Patient übergeben an | set + enum | RTW, KTW, Polizei, Luftrettung · Liste |
| 13.4 | Transportziel | enum | Liste |
| 13.5 | Übergabe/Entlassung | datetime | |
| 13.6 | Bemerkungen | memo | |
| 13.7 | Unterschrift Transport, Unterschrift Personal | sig ×2 | |

### C-14 NACA-Score
| 14.1 | NACA | enum | 0 unverletzt … 7 tot |
|---|---|---|---|

### C-15 Weitere
| Pos | Feld | Typ | Werte / Hinweis |
|---|---|---|---|
| 15.1 | Foto-Upload | Bild | Galerie oder Kamera |
| 15.2 | Wertsachen | memo | |
| 15.3 | Verweigerungserklärung | set + memo + datetime + sig | Erklärungstext aus den Einstellungen (aufgeklärt, entscheidet sich aus eigenem Willen gegen Behandlung und/oder Transport, übernimmt die Verantwortung, keine Ansprüche) · Verweigert: medizinische Behandlung, Transport · Bemerkungen · Zeitpunkt · Unterschrift Patient · Personal 1/2 + Unterschrift |
| 15.4 | Statistik: Einsatzart | enum, farbig | Beratung, Betreuung, chirurgischer Notfall, internistischer Notfall, pädiatrischer Notfall |
| 15.4a | Statistik: Einsatzkriterien | set | Alkohol/Drogen, kein Patient aufgefunden, Nachalarm RD/Notarzt, Patient unter 18 Jahre |
| 15.5 | Verwendetes Material | set + memo | Suche in der Materialliste des Einsatzes, sonst Freitext |

---

## Gemeinsames Kernmodell

### Entitäten und Beziehungen

```
Einsatz (ETB) 1 ── n Patientenkontakt
Patientenkontakt 1 ── 1 Patient (Personendaten)
Patientenkontakt 1 ── n Helfer          (Rolle: verantwortlich / weitere)
Patientenkontakt 1 ── n Messung          (Zeitreihe)
Patientenkontakt 1 ── n Maßnahme         (mit optionaler Zeit)
Patientenkontakt 1 ── n Befund           (Kategorie + Wert)
Patientenkontakt 1 ── n Verletzung       (Region + Art + Schwere)
Patientenkontakt 1 ── n Nachforderung    (Ressource + Zeit + Adressat)
Patientenkontakt 1 ── 0..1 Abschluss     (Zustand + Übergabe/Transport/Entlassung)
Patientenkontakt 1 ── 0..1 Verzicht      (Unterzeichner + Unterschrift)
```

### Mapping A ↔ B

| Konzept | Typ | A (2006) | B (2026) | Anmerkung |
|---|---|---|---|---|
| Einsatzbezeichnung | text | 01.7 Veranstaltung | 02.1 | |
| Einsatz-/Protokollnr. | text | 01.8 lfd. Nr. | 02.2 | |
| Einsatzort | text | 01.4 Ort | 02.6 | |
| Datum | date | 01.2 | 02.3 | |
| Zeit Aufnahme / Ende | time | 01.5 von/bis | 02.4 / 02.5 | |
| Einsatzstellentyp | enum | 01.1 | – | nur A |
| Organisation (KV/OV) | text | 01.3 / 01.6 | – | in B über Einsatz ableitbar |
| Name, Vorname | text | 02.1 + 02.3 | 01.1 | im Modell getrennt speichern |
| Geburtsdatum | date | 02.2 | 01.2 | |
| Geschlecht | enum | 02.4 (m/w) | 01.4 (m/w/d) | Wertemenge von B nehmen |
| Adresse | text | 02.5–02.7 | 01.3, 01.5, 01.6 | Land nur B |
| Kontakt | text | 02.8–02.9 | 01.7 | |
| Fundort / Auffindesituation | memo | 02.10 + 04.1 | 03.1 | |
| Zuführung durch | set | 03 | – | nur A |
| Bewusstsein | enum | 08.2 (3 Stufen) | 04.8 WASB (4 Stufen) | WASB übernehmen; Zuordnung orientiert→W, getrübt→A/S, bewusstlos→B |
| Atmung / Atemweg | set | 08.8 | 04.1–04.2 | gemeinsam: Atemnot, Hyperventilation |
| Kreislauf | set | 08.6 | 04.3–04.6 | gemeinsam: Schock, Puls regelmäßig/unregelmäßig |
| Herz-Kreislauf-Stillstand | bool + times | 08.6 + 11.3 HLW/Defi | 03.4–03.5 | |
| Neurologie | set | 06.2 Neurologie, 08.3 Pupillen | 04.9 FAST | |
| Erkrankung / Leitsymptom | set / text | 06 | 07.1 Arbeitsdiagnose, 04.x Befunde | A Kategorien, B Freitext |
| Vergiftung / Stoffwechsel | bool | 06.2 | 04.10 | |
| Verletzungen | set / memo | 05 (Matrix + Skizze) | 04.13 Ganzkörperuntersuchung | A strukturierter |
| Anamnese (SAMPLE) | memo | – | 04.14 | nur B |
| Messwerte | series | 08.9 (Erstbefund) + 11 (Verlauf) | 05.1 | gemeinsame Felder: Zeit, AF, Puls, RR sys/dia, SpO₂ · nur A: BZ in Reihe, EKG · nur B: Temp. (BZ einzeln) |
| Lagerung | set | 07.2 | 06.2 | gemeinsam: Flach-, Oberkörperhoch-, Schocklagerung, Seitenlage |
| Immobilisation | set | 07.2 | 06.4 | gemeinsam: HWS-Stützkragen, Vakuummatratze, Schienung |
| Sauerstoff | bool / dec | 07.2 | 06.1 | B mit l/min |
| Wundversorgung | bool | 07.2 | 06.3 | |
| Atemweg / Beatmung | set | 07.2 + 11.3 | 03.4, 03.6 | |
| Ersthelfermaßnahmen | enum | 09 | – | nur A |
| Nachforderung | set + time | 13 | 07.2–07.4 | Ressourcenliste vereinigen |
| Zustand bei Abschluss | enum | 10.1 (+ Tod 10.2) | 08.6 | verstorben = Tod am Notfallort |
| Kein Transport | enum | 10.2 | 08.4 | |
| Übergabe an / Transportmittel | text / enum | 14.1, 14.3 | 08.1 | |
| Ziel | text | 14.4 | 08.3 | |
| Entlassungsart | enum | 14.5 | – | nur A |
| Wertsachen | text | 10.4–10.5 | – | nur A |
| Helfer + Unterschrift | text + sig | 14.7 (2×) | 02.7 + 08.7–08.8 | |
| Verzicht / Revers | sig | 14.6 + S2 | 09 | B mit Zeuge/Erziehungsberechtigte |
| DSGVO-Info | bool | – | 01.8 | nur B |
| Bemerkungen | memo | 12 | 03.7, 08.5 | |

### Ergänzungen aus C

| Konzept | Typ | C | Anmerkung |
|---|---|---|---|
| Geschlecht | enum | 01.1 | um „unbekannt“ erweitern |
| PLS-Nummer, Krankenversicherung | text | 01.9–01.10 | neu |
| Erhöhte Vertraulichkeit | bool | 01.11 | neu; Name und Anschrift nur für versorgende Stelle und Führung (Entscheidung 25) |
| Zeiten der Einsatzabwicklung | datetime | 03 | aus verknüpftem Einsatz, sonst erfassen (Entscheidung 28) |
| Bewusstsein | enum / set | 06.D | GCS (mit Summe) und AVPU zusätzlich zu WASB |
| Neurologie | set | 06.D | Pupillen wie A, dazu Extremitätenbewegung |
| xABCDE | set + series | 06 | statt einmaliger Beobachtung: mehrere Beurteilungen mit Zeitpunkt; X (Blutung) neu |
| EKG | enum | 06.C | Werteliste von C ersetzt A 08.7 |
| Anamnese | memo + set | 08 | SAMPLER mit OPQRST statt SAMPLE-Freitext |
| Messwerte | series | 09 | O₂-Zufuhr und BZ als Zeilen; freie Zeilen |
| NACA | enum | 14 | neu |
| Unterschriften | sig | 11–13, 15.3 | Patient, Personal 1/2, Transport |
| Einwilligung Weitergabe, Aufklärung | enum / bool | 11, 12 | konfigurierbar, nicht in mitgelieferten Vorlagen (Entscheidung 27) |
| Foto, Material | Bild / memo | 15.1, 15.5 | Foto später, Material als Freitext, Suche in einer Materialliste später (Entscheidungen 22, 26) |
| Statistik | enum + set | 15.4 | neu; Werte im Admin pflegbar, Grundlage für Auswertungen je Rahmeneinsatz |
| Erklärungstexte | Text | 11.1, 12.1, 15.3 | im Admin pflegbar, je Vorlagenfassung festgehalten; Wortlaut vom DSB, nicht aus der Vorlage übernehmen |

### Empfehlung für das Datenmodell
- Die Wertelisten von C sind Leitschema für die strukturierte Erfassung (xABCDE, SAMPLER/OPQRST, GCS, NACA), die von B für die Felder, die C nicht hat (WASB, FAST); die Zusatzfelder aus A (Zuführung, Verletzungsmatrix, Entlassungsart) werden optional übernommen.
- Das Kernmodell ist der **Feldkatalog** für die Protokollvorlagen (Spezifikation 20, „Protokollarten und Vorlagen“): jede Vorlage wählt daraus aus und ergänzt eigene einfache Felder.
- Messwerte, Maßnahmen und Nachforderungen werden als Zeitreihe bzw. Ereignisliste mit Zeitstempel gespeichert, nicht als feste Spalten. So passen beide Formulare dazu, und die Daten lassen sich im ETB-Verlauf anzeigen.
- Nachforderung und Übergabe/Transport werden als Verweis (`ref`) auf ETB-Einträge bzw. Fahrzeuge aus der Fahrzeugliste geführt.
