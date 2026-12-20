# Abnahmeübung vor dem Produktivbetrieb

Checkliste zum Ausdrucken (Spezifikation 27, drittes externes Review vom
20.12.2026, Abschnitt 6). Die Übung prüft, was kein automatischer Test
nachweist: dass die Einheit mit der App unter echten Störungen arbeiten kann.
Erst danach wird über die nächsten Entwicklungsschritte entschieden, anhand
der Erfahrungen der Bediener.

Rechner:
- **Browser**: die Arbeitsplätze der Übung (ELW-Laptops, Tablets, Handys)
- **einsatz-1**: der Server (SSH über WireGuard, Termius)
- **einsatz-lasttest**: kurzlebige Kopie für Szenario 9 und 10 (Anleitung
  `docs/lasttest.md`, Abschnitte 1 bis 4)

## Vorbereitung

- [ ] Übungs-Rahmeneinsatz „Abnahmeübung“ mit Haken **Übung/Test** anlegen.
- [ ] Mindestens drei Arbeitsplätze, jeder mit **eigenem Konto** (Führung bzw.
      Führungsassistenz), in der Führung eingeteilt.
- [ ] Ein Beobachter je Arbeitsplatz mit Papier und Uhr: Er notiert Uhrzeit,
      was getan wurde und was auffiel. Diese Notizen sind das Ergebnis.
- [ ] Papier-ETB als Rückfall liegt bereit.
- [ ] Zwei Fahrzeuge mit Traccar-Gerät im Übungs-Rahmeneinsatz.
- [ ] Uhrzeit des Übungsbeginns: ________

## Szenarien

Je Szenario: Ergebnis ankreuzen, Abweichungen mit Uhrzeit notieren.

### 1. Drei Arbeitsplätze schreiben gleichzeitig je 100 ETB-Einträge

Ablauf: Alle drei schreiben möglichst gleichzeitig, je 100 kurze Einträge
(„P1-001“, „P2-001“ …). Alternativ als Lasttest auf der Kopie:
`LT_WRITERS=3 LT_ENTRIES=100` (`docs/lasttest.md`, Abschnitt 6).

Erfolgskriterium: 300 Einträge, jede Nummer genau einmal, keine Lücke, kein
Eintrag doppelt; jeder trägt den richtigen Urheber.

- [ ] erfüllt  - [ ] nicht erfüllt   Notiz: ______________________________

### 2. 45 Minuten Internetausfall

Ablauf: Am Router des ELW das Internet trennen (WLAN bleibt). Weiter
schreiben, mindestens 20 Einträge je Platz. Nach 45 Minuten wieder verbinden.

Erfolgskriterium: Kopf der Lageansicht zeigt „Offline · Stand hh:mm“ und die
Zahl wartender Einträge; nach dem Wiederverbinden sind alle Einträge ohne
Zutun übertragen, mit „offline erfasst hh:mm, nachgetragen“. Keiner steht
rot oder als „Übertragung scheitert wiederholt“.

- [ ] erfüllt  - [ ] nicht erfüllt   Notiz: ______________________________

### 3. Serverneustart während des Einsatzes

Ablauf: Während geschrieben wird, die App neu starten.

**einsatz-1**:

```
cd /opt/einsatz && sudo docker compose -f compose.prod.yaml restart app
```

Erfolgskriterium: Alle Arbeitsplätze zeigen kurz „Verbindung wird
aufgebaut“ und danach wieder „Live“, ohne neu zu laden; Einträge aus der
Zwischenzeit kommen nach.

- [ ] erfüllt  - [ ] nicht erfüllt   Notiz: ______________________________

### 4. Zwei Arbeitsplätze übernehmen dasselbe Fahrzeug

Ablauf: Einen zweiten Übungs-Rahmeneinsatz als Vorbereitung anlegen, in dem
dasselbe Fahrzeug eingeplant ist. Zwei Plätze eröffnen bzw. übernehmen
gleichzeitig.

Erfolgskriterium: Das Fahrzeug steht danach in genau einem Rahmeneinsatz; der
andere Platz bekommt eine verständliche Meldung; beide ETB nennen den Vorgang.

- [ ] erfüllt  - [ ] nicht erfüllt   Notiz: ______________________________

### 5. Personalwechsel mit wartenden Offline-Einträgen

Ablauf: Platz A offline schalten (Flugmodus), drei Einträge schreiben. Ohne
abzumelden übernimmt Person B denselben Browser (B meldet sich an). Dann
wieder online. Danach meldet sich A erneut an.

Erfolgskriterium: Die Einträge von A stehen „wartet auf Anmeldung von A“,
gehen nicht unter dem Namen von B ein und kommen nach der Anmeldung von A
vollständig an. Abmelden mit wartenden Einträgen fragt vorher nach.

- [ ] erfüllt  - [ ] nicht erfüllt   Notiz: ______________________________

### 6. Einsatzabschluss mit drei Offline-Geräten

Ablauf: Drei Geräte offline, auf jedem zwei Einträge. Die Führung schließt
den Rahmeneinsatz ab (Abschlussdialog lesen: nennt er die Geräte?). Danach
die Geräte nacheinander wieder verbinden; eine Führungsassistenz öffnet dafür
nur „Mein Dienst“.

Erfolgskriterium: Alle sechs Einträge stehen als „nach Abschluss
nachgetragen“ im ETB; das neueste Archiv (Fassung im Dateinamen) enthält
alle; der Versand per E-Mail schickt die neueste Fassung, und das technische
Einsatzprotokoll nennt sie.

- [ ] erfüllt  - [ ] nicht erfüllt   Notiz: ______________________________

### 7. Vollständiger Browserspeicher

Ablauf: Auf einem Platz den Speicher füllen (Browser-Konsole, F12):

**Browser**:

```
try { for (let i = 0; ; i++) localStorage.setItem("fuell-" + i, "x".repeat(100000)); } catch (e) { console.log("voll") }
```

Dann offline gehen und einen Eintrag schreiben. Danach aufräumen:

**Browser**:

```
Object.keys(localStorage).filter((k) => k.startsWith("fuell-")).forEach((k) => localStorage.removeItem(k))
```

Erfolgskriterium: Eine rote Meldung sagt, dass der Eintrag nicht gespeichert
werden konnte; der Text bleibt im Feld. Nichts verschwindet stillschweigend.

- [ ] erfüllt  - [ ] nicht erfüllt   Notiz: ______________________________

### 8. Unterbrochene Archiverstellung

Ablauf: Direkt nach „Abschließen“ die App neu starten (Befehl wie in
Szenario 3), solange das Archiv entsteht. Danach in der Übersicht der
Rahmeneinsätze „⋯“ → „Archiv erzeugen“.

Erfolgskriterium: Fehlt das Archiv, bietet das Menü „Archiv erzeugen“ an;
scheitert es, erscheint eine Meldung mit Grund; ein zweiter Versuch gelingt.
Das technische Einsatzprotokoll nennt beides.

- [ ] erfüllt  - [ ] nicht erfüllt   Notiz: ______________________________

### 9. Wiederherstellung aus der externen Sicherung

Ablauf: Auf der Kopie **einsatz-lasttest** (nie auf einsatz-1) die neueste
Sicherung aus der Storage Box zurückspielen, wie in `README.md` unter „Nach
einem Ausfall des Servers“ und „Zurückspielen“ beschrieben.

Erfolgskriterium: Die Übung ist vollständig da: ETB mit allen Nachträgen, alle
Fassungen des Archivs (Download mit `?fassung=1` usw.), Patientenprotokolle
lesbar, Anmeldung mit zweitem Faktor geht.

- [ ] erfüllt  - [ ] nicht erfüllt   Notiz: ______________________________

### 10. 20 Benutzer und 30 Fahrzeugtracker

Ablauf: Lasttest auf der Kopie mit 20 Lageansichten, drei schreibenden
Plätzen und 30 Geräten (`docs/lasttest.md`, Abschnitt 6, mit `LT_WRITERS=3`
und `LT_DEVICES` mit 30 Kennungen).

Erfolgskriterium: Werte in der linken Spalte der Tabelle „Was die Zahlen
bedeuten“ (`docs/lasttest.md`); 0 fehlende und 0 doppelte Einträge.

- [ ] erfüllt  - [ ] nicht erfüllt   Notiz: ______________________________

## Auswertung

- [ ] Handlung ↔ Dokumentation abgleichen: Stimmen ETB, Papiernotizen der
      Beobachter und Archiv überein?
- [ ] Jeden Bediener kurz fragen: Was war unklar? Wo hat er gezögert? Was hat
      gefehlt?
- [ ] Ergebnisse und Notizen in den Thread geben; erst danach werden neue
      Funktionen oder Änderungen entschieden.
