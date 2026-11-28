# Feature: Patienten- und Betroffenenzähler

Allgemeine Vorgaben: siehe `00-uebersicht.md`.

## Ziel

Statt einer vollständigen Patientenregistrierung zeigt die Anwendung pro Einsatz und Station, wie viele Patienten und Betroffene aktuell vor Ort sind. Gezählt wird mit einer einfachen Handy-Ansicht an der Station.

## Anforderungen

### Zählung an der Station
- Einfache Ansicht mit großen Schaltflächen: Patient zu/ab, Betroffener zu/ab.
- Optional Sichtungskategorie für Patienten (SK I bis III, ggf. SK IV / ohne Kategorie).
- Optional eine laufende Nummer pro Zugang, die auf einer Anhängekarte notiert werden kann; keine Namen, keine Personendaten.
- Zugriff über einen QR-Code pro Station, technisch wie der Helfer-Zugang (`04`), mit dem Recht „Zählen an Station X“.

### Übersicht
- Aktuelle Zahlen pro Station und gesamt, getrennt nach Patienten, Betroffenen und ggf. Sichtungskategorie.
- Verlauf über die Zeit.
- Abtransporte als eigene Abgangsart (z. B. „Transport“, „entlassen“) für eine einfache Bilanz.
- Sichtbar im ELW und in der Mobilansicht für Einsatzleiter (`05`).

### Dokumentation
- Jede Zählung wird mit Zeitstempel und Station gespeichert. Korrekturen über Gegenbuchung, nicht durch Löschen.
- Optional: zusammenfassende ETB-Einträge in einstellbarem Intervall (z. B. stündlich) oder bei manueller Auslösung.

## Akzeptanzkriterien

- Zahlen sind sofort bei allen Betrachtern aktualisiert.
- Ein Zähler kann nicht unter null fallen; Fehlbedienungen lassen sich korrigieren.
- Es werden keine personenbezogenen Daten erfasst.
- Tests für Zählung, Gegenbuchung, Summen und Stations-Isolation.
