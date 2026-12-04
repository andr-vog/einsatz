# Feature: Patientenprotokoll

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Begriffe: siehe `UBIQUITOUS_LANGUAGE.md` (Rahmeneinsatz, Einsatz, Stelle, Mitarbeit, Raumkonto, technisches Einsatzprotokoll). Felder und gemeinsames Datenmodell: siehe Anhang `20-patientenprotokoll-feldliste.md`. Bezug: Spezifikation 04 (Helfer-Zugang, zurückgestellt), 08 (Patienten- und Betroffenenzähler), 11 (Archiv), 19 (Raumkonto als Muster).

**Zeitpunkt:** nächstes größeres Vorhaben nach den Security-Themen. Vor der Umsetzung sind die offenen Fragen zum Datenschutz zu klären (siehe unten); bis dahin nicht implementieren.

## Ziel

Patienten werden digital mit einem Protokoll erfasst, statt auf dem Papierformular. Am intensivsten wird das in der **UHS** gebraucht, wo ein Patient über längere Zeit versorgt und an den Rettungsdienst übergeben wird. Grundsätzlich soll aber **jeder eingeteilte Helfer** für sich Protokolle schreiben können, z. B. eine San-Streife an der Strecke.

## Ausgangslage

### Wunsch (Andreas, 04.12.2026)

- Hauptnutzung in der UHS; daneben schreibt jeder eingeteilte Helfer eigene Protokolle.
- **Zugriff nur während der Veranstaltung bzw. des Einsatzes.** Nach Ende des Rahmeneinsatzes kein Zugriff mehr.
- **Die UHS braucht den längeren Zugriff.** Eine Versorgung mit der vollständigen Versorgungskette kann 2 bis 3 Stunden dauern, manchmal länger. Eine feste Zeitgrenze je Protokoll gibt es deshalb nicht.

### Wunsch der Zugführung (02.12.2026)

- Ein gemeinsames Datenmodell, zwei **Eingabemasken**: nach dem DRK-Patientenprotokoll (2006) und nach dem SANprotokoll (2026), damit Helfer in der gewohnten Reihenfolge erfassen.
- Standard-Maske je Nutzer bzw. Gerät; Umschalten jederzeit, auch mitten im Protokoll, ohne Werteverlust.
- Felder ohne Gegenstück in der anderen Maske stehen dort in einem Zusatzbereich. Nicht eindeutig umrechenbare Werte (z. B. „getrübt“ → WASB A oder S) werden als „bitte ergänzen“ markiert.
- Druck/PDF je Formular optional später.

## Begriffe (Vorschlag)

- **Patientenprotokoll**: die Dokumentation eines Patientenkontakts in einem Rahmeneinsatz, von der Aufnahme bis zu Übergabe, Entlassung oder Verzicht. Laufende Nummer je Rahmeneinsatz („P 12“), analog zu „E 3“.
- **UHS**: eine Stelle der Art `uhs` (gibt es seit Spezifikation 19 Schritt 2).
- **Übergabe**: das Protokoll wechselt innerhalb des Rahmeneinsatzes in die Verantwortung einer anderen Stelle oder eines anderen Helfers, z. B. Streife → UHS. Die Übergabe an den Rettungsdienst ist dagegen ein Abschluss des Protokolls.
- **Eingabemaske**: eine der beiden Darstellungen des Protokolls (2006 oder 2026) auf demselben Datenmodell.

Die Begriffe kommen bei der Umsetzung in `UBIQUITOUS_LANGUAGE.md`.

## Anforderungen

### Wer schreibt

- In der **UHS**: alle, die dort eingesetzt sind. Das kann ein angemeldeter Nutzer sein (Admin, Führung, Mitarbeit mit Zuweisung) oder ein Gerät der UHS ohne eigenes Konto, angemeldet per QR-Code nach dem Muster des Raumkontos (Spezifikation 19). Ein solches **UHS-Gerät** sieht nur seine UHS und deren Protokolle.
- **Eingeteilte Helfer** außerhalb der UHS schreiben eigene Protokolle. Wie sie sich anmelden, ist offen (siehe Frage 3).
- Urheber jeder Erfassung und Änderung wird festgehalten: Nutzername bzw. Stelle und Gerät (wie beim Raumkonto), als Momentaufnahme.

### Wer sieht was

- Ein Helfer sieht nur die Protokolle, die er angelegt hat oder die ihm übergeben wurden.
- Eine UHS sieht die Protokolle, die bei ihr angelegt oder an sie übergeben wurden.
- Welche Inhalte Führung und ELW sehen, ist offen (siehe Frage 4).
- Nie sichtbar in Ansichtslinks, in der Lagekarte und im Raumkonto eines Bereitstellungsraums.

### Zugriffsdauer

- Der Zugriff hängt am **Rahmeneinsatz**: Protokolle lassen sich nur in einem aktiven Rahmeneinsatz anlegen, lesen und bearbeiten. Mit dem **Abschluss des Rahmeneinsatzes** endet jeder Zugriff über die Anwendung, auch das Lesen, und alle UHS-Geräte werden abgemeldet.
- **Keine feste Zeitgrenze je Protokoll.** Ein Protokoll bleibt offen, bis es abgeschlossen wird (Übergabe an den Rettungsdienst, Entlassung, Verzicht). Eine Versorgung von mehreren Stunden darf nicht an einem Ablauf scheitern.
- UHS-Geräte bleiben angemeldet, bis sie abgemeldet werden, der Rahmeneinsatz endet oder sie wie Raumgeräte zu lange unbenutzt waren; die Bildschirmsperre greift viel früher (siehe Voraussetzung 5).
- Ob der Zugriff einzelner Helfer schon früher endet (z. B. nach der Übergabe an die UHS), ist offen (siehe Frage 5).
- In der **Vorbereitung** (Spezifikation 15) sind Protokolle gesperrt, wie ETB und Stärke.

### Erfassung

- Grundlage ist das gemeinsame Kernmodell im Anhang; die Wertelisten des SANprotokolls 2026 sind Leitschema, die Zusatzfelder aus 2006 kommen optional dazu.
- Zwei Eingabemasken wie oben beschrieben; Standard-Maske je Nutzer bzw. Gerät.
- Gut bedienbar am Tablet und Smartphone, mit großen Bedienelementen. Pflichtangaben auf das Nötigste beschränken; ein Protokoll lässt sich ohne Namen anlegen, wenn der Patient unbekannt ist.
- Messwerte, Maßnahmen und Nachforderungen als Zeitreihe bzw. Ereignisliste mit Zeitstempel, vorbelegt mit „jetzt“, nachträglich änderbar.
- Optional Verknüpfung mit einem **Einsatz** (z. B. verletzter Läufer „E 3“, Patient kommt danach in die UHS) und mit eingesetzten Fahrzeugen für Nachforderung und Transport.

### Änderungen

- Werte werden nie still überschrieben oder gelöscht: jede Änderung behält Urheber, Zeitpunkt und den vorherigen Wert und ist im Verlauf des Protokolls sichtbar (wie die Fassungen eines ETB-Eintrags).
- Ein abgeschlossenes Protokoll ist schreibgeschützt; ein versehentlich angelegtes wird als „ohne Patientenkontakt“ abgeschlossen, nicht gelöscht.

### Versorgungskette

- Ein Protokoll kann innerhalb des Rahmeneinsatzes übergeben werden (Streife → UHS, UHS → andere UHS). Die übernehmende Stelle bzw. der übernehmende Helfer führt dasselbe Protokoll weiter; was vorher erfasst wurde, bleibt mit Urheber erhalten.
- Übergabe an den Rettungsdienst (Funkrufname, Ziel, Zeit) schließt das Protokoll ab.

### ETB und Protokolle

- Das ETB enthält **keine Gesundheitsdaten und keine Namen**. Vorschlag: nur Ereignisse mit Protokollnummer, z. B. „P 12 in UHS 1 aufgenommen“, „P 12 an RTW 1/83-1 übergeben“. Ob überhaupt etwas ins ETB geht, ist offen (siehe Frage 8).
- Ins technische Einsatzprotokoll: Anlegen, Übergabe, Abschluss eines Protokolls, An- und Abmeldung von UHS-Geräten. Keine Inhalte.

## Datenmodell (Skizze)

- `patient_records`: Rahmeneinsatz, laufende Nummer, Stelle (UHS) bzw. verantwortlicher Helfer, optional Einsatz, Status (offen, abgeschlossen), Abschlussart, angelegt von/um, zuletzt geändert. Nicht löschbar.
- Werte nach dem Kernmodell im Anhang: Personendaten, Befunde, Verletzungen, Maßnahmen, Messungen, Nachforderungen, Abschluss, Verzicht; Zeitreihen und Ereignislisten als eigene Tabellen mit Zeitstempel.
- Änderungsverlauf je Wert mit Urheber und Zeitpunkt.
- UHS-Geräte nach dem Muster von `room_devices`, ggf. dieselbe Tabelle mit der Art der Stelle.
- Wo und wie die Daten liegen (eigene Datenbank oder Rolle, Verschlüsselung), hängt an Frage 2.

## Sicherheit und Datenschutz

- Gesundheitsdaten sind besondere Kategorien personenbezogener Daten (Art. 9 DSGVO). Vor der Umsetzung klären, siehe Fragen 1 und 2.
- Jede Action und Route prüft serverseitig Rahmeneinsatz, Status, Stelle bzw. Helfer und Protokoll, nicht nur die Oberfläche.
- Antworten mit `Cache-Control: no-store`; kein Service Worker, kein `localStorage`, keine Offline-Daten auf dem Gerät.
- Keine Protokollinhalte in Logs, im Systemprotokoll, im technischen Einsatzprotokoll, im ETB, in Ansichtslinks oder in Live-Updates an Unbeteiligte.
- Das allgemeine PDF/A-Archiv (Spezifikation 11) enthält keine Protokolle, weil jeder, der im Rahmeneinsatz mitarbeiten darf, es herunterladen kann.
- Datenschutzerklärung um das Patientenprotokoll ergänzen.

## Voraussetzungen vor dem Bau (Security-Audit, Dezember 2026)

Technische Seite; die Rechtsfragen klärt der Datenschutzbeauftragte (Fragen 1 und 2). Erst wenn diese Punkte erfüllt oder bewusst entschieden sind, beginnt Schritt 2.

1. **Verantwortlicher und Grundlage.** Die Datenschutzerklärung nennt heute eine Privatperson und schließt Gesundheitsdaten ausdrücklich aus. Zu klären: verantwortliche Stelle, Grundlage nach Art. 9 DSGVO, Verzeichnis der Verarbeitungstätigkeiten, voraussichtlich eine Datenschutz-Folgenabschätzung (Art. 35), ein Auftragsverarbeitungsvertrag mit dem Hoster, der Gesundheitsdaten abdeckt, und die Information des Patienten.
2. **Verschlüsselung im Ruhezustand.** Heute sind nur TOTP-Geheimnisse verschlüsselt. Nötig: Feldverschlüsselung der Protokollinhalte mit eigenem Schlüssel, Schlüsselkennung und Rotation. Am besten ein Schlüssel je Rahmeneinsatz: wird er vernichtet, sind auch alte Sicherungen unlesbar. Dazu verschlüsselte Sicherungen im Werkzeug selbst und TLS zur Datenbank als Pflicht, nicht nur als Warnung.
3. **Getrennte Datenbankrolle.** Patiententabellen in einem eigenen Schema mit eigener Rolle, die nur das Patientenmodul nutzt; die allgemeine Laufzeitrolle kommt nicht an sie heran.
4. **Protokoll der Lesezugriffe.** Jeder Lesezugriff auf ein Protokoll wird festgehalten (wer, welches Gerät, wann, welches Protokoll), unveränderbar wie das Systemprotokoll und ohne Inhalte.
5. **Personenbezug auf geteilten Geräten.** Ein UHS-Tablet braucht eine Bildschirmsperre mit PIN und eine Namensangabe je Eintrag. Die Sitzung darf lang leben, die Sperre nicht. Gerätenummer im Urheber und Leerlaufgrenze wie beim Raumgerät.
6. **Rechte je Protokoll.** Rechte je Stelle und Helfer statt nur der Zugehörigkeit zum Rahmeneinsatz. Admins sehen keine Inhalte, höchstens über einen begründeten und protokollierten Notzugriff.
7. **Löschkonzept.** Die Anwendung ist auf „nichts löschbar“ gebaut, und Sicherungen behalten Daten weiter. Nötig: eine festgelegte Frist, Export, Löschen einschließlich Änderungsverlauf und Sicherungen (siehe Punkt 2) sowie ein Weg für Auskunft und Berichtigung.
8. **Ende des Zugriffs in der Datenbank.** „Nach Abschluss kein Zugriff“ gilt in der Datenbank, nicht nur in der App; ein abgeschlossener Rahmeneinsatz lässt sich nicht wieder öffnen.
9. **Kein Abfluss an Dritte.** Fundort und Adresse eines Patienten gehen nicht an Photon, What3Words oder MapTiler. Die Ortssuche in Patientenfeldern ist gesperrt oder läuft über einen selbst betriebenen Dienst.
10. **Verfügbarkeit und Anmeldung.** Die Anmeldung darf sich von außen weder blockieren noch erschöpfen lassen (Audit-Funde M1 und M2). Zwei-Faktor ist Pflicht für Konten mit Zugriff auf Patientenprotokolle.

## Offene Fragen

Nicht entschieden; vor der Umsetzung mit Andreas, Zugführung und Datenschutzbeauftragtem des DRK klären.

1. **Was passiert mit den Protokollen nach Ende des Rahmeneinsatzes?** In der Anwendung gibt es dann keinen Zugriff mehr. Offen ist, ob die Daten sofort gelöscht werden, nach einer Frist, oder vorher exportiert werden (z. B. PDF je Protokoll an Kreisverband oder Bereitschaftsleitung) und von wem. Dazu klären, welche Aufbewahrungspflicht für Patientenprotokolle im Sanitätsdienst gilt und wer verantwortliche Stelle ist.
2. **Datenschutz:** Rechtsgrundlage, Verzeichnis der Verarbeitungstätigkeiten, ob eine Datenschutz-Folgenabschätzung nötig ist, Informationspflicht gegenüber dem Patienten (das SANprotokoll hat dafür „DSGVO-Infoblatt ausgehändigt“), Verschlüsselung der Daten in der Datenbank und ggf. eigene Datenbank mit eigener Rolle (Anregung aus THOT, siehe Entscheidungsliste).
3. **Wie melden sich eingeteilte Helfer an?** Möglich sind ein Konto mit der Rolle Mitarbeit und Zuweisung, ein persönliches Gerät per QR-Code nach dem Muster des Raumkontos, oder der Helfer-Zugang aus Spezifikation 04 (zurückgestellt), der dafür wieder aufgenommen würde. Woher weiß die Anwendung, wer „eingeteilt“ ist?
4. **Was sehen Führung und ELW?** Vorschlag zur Diskussion: eine Übersicht ohne Gesundheitsdaten (Nummer, Stelle, Status, Aufnahme, Übergabe), Inhalte nur für die versorgende Stelle. Soll ein Arzt oder die UHS-Leitung alle Protokolle des Rahmeneinsatzes sehen?
5. **Endet der Zugriff eines einzelnen Helfers früher** als mit dem Rahmeneinsatz, z. B. nach Übergabe oder Abschluss seines Protokolls, während die UHS bis zum Ende Zugriff behält?
6. **Unterschriften** (Helfer, Verzicht/Revers des Patienten): digital am Gerät, oder bleibt der Revers auf Papier und das Protokoll vermerkt nur „unterschrieben“?
7. **Was bekommt der Rettungsdienst bei der Übergabe mit?** Ausdruck vor Ort, Anzeige am Gerät, weiterhin Papier?
8. **ETB:** Sollen Aufnahme und Übergabe mit Protokollnummer ins ETB, oder bleibt das ETB ganz frei von Patientenbezug?
9. **Patientenzähler (08):** eigenständig lassen oder aus den Protokollen speisen?
10. **Rückfall auf Papier:** Werden Papierprotokolle nachträglich erfasst, wenn die Anwendung ausfällt?

## Schritte (Vorschlag)

1. Offene Fragen 1 und 2 mit dem Datenschutzbeauftragten klären und die Voraussetzungen vor dem Bau erfüllen; Ergebnis hier eintragen.
2. Datenmodell und eine Eingabemaske (SANprotokoll 2026) in der Hauptanwendung, für Nutzer in einer UHS.
3. UHS-Ansicht für Tablet und Smartphone und UHS-Gerät per QR-Code (zieht die geparkte „UHS-Ansicht“ ähnlich der Raumansicht vor).
4. Übergabe innerhalb der Versorgungskette.
5. Zweite Eingabemaske (2006) mit Umschalten.
6. Protokolle eingeteilter Helfer außerhalb der UHS (nach Frage 3).
7. Export bzw. Löschen nach Ende des Rahmeneinsatzes (nach Frage 1).

## Akzeptanzkriterien (vorläufig)

- In einer UHS lässt sich ein Protokoll am Tablet anlegen, über mehrere Stunden fortführen und mit Übergabe an den Rettungsdienst abschließen, ohne dass ein Zeitlimit greift.
- Nach Abschluss des Rahmeneinsatzes liefert jeder Zugriff auf ein Protokoll einen Fehler, offene Live-Verbindungen werden beendet und UHS-Geräte sind abgemeldet.
- Ein Helfer bzw. eine UHS kommt serverseitig nur an die eigenen bzw. übergebenen Protokolle, nie an die eines anderen Rahmeneinsatzes.
- Umschalten der Eingabemaske verliert keine Werte.
- Jede Änderung ist mit Urheber und Zeitpunkt im Verlauf sichtbar; nichts wird gelöscht.
- Keine Protokollinhalte im ETB, im technischen Einsatzprotokoll, in Ansichtslinks oder im allgemeinen Archiv.
- Tests für Rechte, Isolation zwischen Rahmeneinsätzen und Stellen, Ende des Zugriffs, Übergabe, Änderungsverlauf und das `no-store`-Verhalten.

## Nicht in diesem Schritt

- Sichtung und MANV-Registrierung.
- Schnittstellen zum Rettungsdienst oder zu Fremdsystemen.
- Vorbelegung von Helfernamen aus dem HiOrg-Server.
