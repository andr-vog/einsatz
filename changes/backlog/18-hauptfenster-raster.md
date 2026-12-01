# Feature: Hauptfenster als Raster (angelehnt an EDP)

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Begriffe: siehe `UBIQUITOUS_LANGUAGE.md`. Baut auf Spezifikation 17 (Mehrfensterbetrieb im ELW) auf.

## Ziel

Im Zwei-Fenster-Modus (Karte im Kartenfenster) zeigt das Hauptfenster nicht mehr eine Ansicht auf einmal, sondern ein festes Raster wie in EDP: Einsatzmaske, Fahrzeugdisposition und Übersicht bzw. ETB nebeneinander, darunter alle Einsätze. Wer disponiert, sieht alles Nötige ohne Umschalten.

## Ausgangslage (Stand 01.12.2026)

Das Hauptfenster zeigt eine Ansicht auf einmal (ETB, Stärke, Fahrzeuge, Einsätze), umgeschaltet über die Leiste unten; mit Kartenfenster in voller Breite. Ein geöffneter Einsatz ersetzt die Einsatzliste durch seine Detailansicht.

## Entscheidungen (01.12.2026)

- Das Raster gilt im **Hauptfenster am Desktop, solange ein Kartenfenster offen ist**. Ohne Kartenfenster (Laptop) und am Handy bleibt es bei den einzelnen Ansichten.
- Die **Einsatzmaske ist immer da**. Ist kein Einsatz gewählt, zeigt sie den Rahmeneinsatz (Kopfdaten, Stärke kurz) mit „Neuer Einsatz“.
- Die **Fahrzeugdisposition** betrifft den gewählten Einsatz: zweigeteilt in „Aktueller Einsatz“ und „Rahmeneinsatz“ (Pool), **Ziehen und Ablegen** dazwischen.
- Rechts mehrere **Reiter**: ETB, Stellen (UHS u. a.), Bereitstellung (Spezifikation 19), Stärke.

## Aufbau

```
┌───────────────┬───────────────────┬─────────────────────┐
│ Einsatzmaske  │ Fahrzeuge         │ Reiter:             │
│               │ ┌───────────────┐ │ ETB · Stellen ·     │
│               │ │Aktueller Eins.│ │ Bereitstellung ·    │
│               │ └───────────────┘ │ Stärke              │
│               │ ┌───────────────┐ │                     │
│               │ │Rahmeneinsatz  │ │                     │
│               │ └───────────────┘ │                     │
├───────────────┴───────────────────┴─────────────────────┤
│ Alle Einsätze: unerledigt · laufend · abgeschlossen      │
└──────────────────────────────────────────────────────────┘
```

Spaltenbreiten etwa 1 : 1 : 1,2; die Einsatzleiste unten etwa ein Viertel der Höhe, in der Höhe verstellbar. Jede Spalte scrollt für sich.

## Anforderungen

### Einsatzmaske (links)
- **Kein Einsatz gewählt:** Kopf des Rahmeneinsatzes (Bezeichnung, Status, Beginn, Abschnitte, Gesamtstärke), darunter Knopf **„Neuer Einsatz“**, der das Formular direkt in der Maske öffnet (kein Dialog).
- **Einsatz gewählt:** die heutige Detailansicht (Angaben, Bearbeiten, Abschließen, ETB des Einsatzes mit Eingabe). Oben **„← Rahmeneinsatz“** zurück und **„Neuer Einsatz“**.
- „Einsatz hier anlegen“ aus dem Kartenfenster öffnet das Formular in der Maske.

### Fahrzeugdisposition (Mitte)
- **Oben „Aktueller Einsatz“:** die dem gewählten Einsatz zugewiesenen Fahrzeuge mit FMS-Status, Sprechwunsch und Besatzung. Ohne gewählten Einsatz ausgeblendet bzw. Hinweis „Einsatz wählen“.
- **Unten „Rahmeneinsatz“:** der Pool (eingesetzt, keinem Einsatz zugewiesen), dazu Fahrzeuge anderer Einsätze gedimmt mit „E 2“, damit Umdisponieren geht. Status-Kacheln und Filter wie heute.
- **Ziehen und Ablegen:** Pool → Aktueller Einsatz weist zu; Aktueller Einsatz → Pool löst die Zuweisung (Fahrzeug zurück in den Pool); ein Fahrzeug eines anderen Einsatzes → Aktueller Einsatz disponiert um. Alles über die bestehenden Aktionen, also mit denselben ETB- und Protokolleinträgen. Ablegen auf einen Einsatz in der Einsatzleiste unten weist ebenfalls zu.
- Ziehen hat immer eine Alternative per Klick bzw. Tastatur (heutiges „Fahrzeug zuweisen“), für Touch und Barrierefreiheit.
- Fahrzeug einsetzen, Besatzung, Herauslösen bleiben wie heute (über das Fahrzeug).

### Reiter (rechts)
- **ETB** des Rahmeneinsatzes (wie heute, mit Eingabe). Neue Einträge markieren den Reiter, solange er nicht offen ist.
- **Stellen**: UHS und andere Stellen mit Stärke (heutige Stärke-Ansicht).
- **Bereitstellung**: Bereitstellungsräume mit Fahrzeugen im Raum (Spezifikation 19).
- **Stärke**: Gesamtstärke und Stärkemeldungen.

### Einsatzleiste (unten)
- Alle Einsätze in drei Spalten bzw. Gruppen **Unerledigt · Laufend · Abgeschlossen** (Abgeschlossene einklappbar), je Zeile „E 3“ in Nadelfarbe, Bezeichnung, Stichwort, Ort, zugewiesene Fahrzeuge, Alter seit Meldung.
- Klick wählt den Einsatz (Maske links, Disposition Mitte, Karte im Kartenfenster springt, sofern das Schloss offen ist).

## Akzeptanzkriterien

- Mit offenem Kartenfenster am Desktop zeigt das Hauptfenster das Raster; ohne Kartenfenster und am Handy die einzelnen Ansichten wie heute.
- Ohne gewählten Einsatz zeigt die Maske den Rahmeneinsatz mit „Neuer Einsatz“; mit gewähltem Einsatz dessen Details und „← Rahmeneinsatz“.
- Ein Fahrzeug aus dem Pool auf „Aktueller Einsatz“ gezogen ist dem Einsatz zugewiesen, mit denselben Einträgen wie beim Zuweisen per Klick; zurückgezogen ist es wieder im Pool.
- Tests für Raster-Umschaltung, Maske, Ziehen und Ablegen (inkl. Tastatur-Alternative) und Einsatzleiste.

## Offene Fragen

- Soll das Raster auch ohne Kartenfenster wählbar sein (großer Bildschirm, Karte im Raster)?
