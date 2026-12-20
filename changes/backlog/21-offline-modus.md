# 21 Offline-Modus im ELW

**Status:** umgesetzt (Dezember 2026), Variante „Browser-Offline je Gerät“ (Andreas, 06.12.2026).

## Ziel

Fällt im ELW das Netz aus, steht die App nicht: Das ETB lässt sich weiterschreiben, die Lagekarte zeigt den zuletzt geladenen Stand mit vorab gespeicherten Kacheln, und jeder sieht, dass er offline ist.

## Verworfene Varianten

- **Lokaler Server im ELW** (Mini-PC mit eigener Instanz und Zwei-Wege-Abgleich): Alle Geräte im ELW sähen sich offline gegenseitig, aber großer Umbau. Später möglich.
- **Nur Hinweis und Kachelvorrat**: ETB-Rückfall wäre Papier mit Nacherfassung.

## Umsetzung

1. **Offline-Hinweis** im Kopf der Lageansicht: orange „Offline seit 14:32 · 2 warten“, sobald die Live-Verbindung abreißt oder der Browser kein Netz meldet; blau, solange wartende Einträge übertragen werden; rot, wenn der Server einen abgewiesen hat. Ein Klick erklärt, was offline geht. Mit Verbindung steht dort ein leises „Live“ (mit Zeit des letzten Ladens), ohne Verbindung „Offline · Stand 14:32“ mit dem Stand der angezeigten Lage (Spezifikation 27).
2. **ETB weiterschreiben:** Ein neuer Eintrag (Rahmeneinsatz und Einsatz, mit Von/An/Weg) geht wie bisher an den Server. Fehlt die Verbindung (Browser offline, Aufruf scheitert oder antwortet nicht binnen 10 s), wartet er in der **Warteschlange** im `localStorage` und geht beim Wiederverbinden von selbst nach (alle 20 s, solange irgendeine Lageansicht offen ist, gleich welches Rahmeneinsatzes). Jeder wartende Eintrag behält das ETB, für das er geschrieben wurde (Rahmeneinsatz oder Einsatz), auch wenn der Einzeleinsatz inzwischen zum Rahmeneinsatz erweitert wurde. Lässt er sich auch auf dem Gerät nicht speichern (Speicher voll oder gesperrt), bleibt der Text im Feld und eine rote Meldung sagt es; er gilt nie als zwischengespeichert, ohne es zu sein. Im Offline-Hinweis lassen sich alle wartenden Einträge als Text kopieren (Spezifikation 27). Bearbeiten und Annullieren gehen offline nicht.
   - **Abgleich je ETB getrennt** (drittes Review): Scheitert ein Eintrag technisch (Aufruf wirft), warten die späteren desselben ETB bis zur nächsten Runde (Reihenfolge bleibt), die anderer ETB gehen weiter. Hat der Server in derselben Runde andere Einträge beantwortet, lag es am Eintrag: Er zählt einen Fehlschlag, nach drei „hängt“ er („Übertragung scheitert wiederholt“, rot, Text kopierbar). Er wird weiter versucht, hält sein ETB aber nicht mehr auf. Antwortet der Server in einer Runde gar nicht, zählt nichts (Verbindung fehlt).
   - **Abgewiesene unter „Mein Dienst“** (drittes Review): Dort stehen die eigenen abgewiesenen und hängenden Einträge einzeln, mit Erfassungszeit, ETB (Name bei der Erfassung, fehlt bei älteren Einträgen), Grund und „Text kopieren“; „Verwerfen“ erst nach „Ja, verwerfen“ (auch in der Lageansicht). Die Lageansicht ist nach dem Ende der Einteilung oft nicht mehr erreichbar.
3. **Zeit, Urheber, Revisionssicherheit** (Migration 079):
   - Nummer und `created_at` vergibt weiter der Server beim Eingang; die Reihenfolge im ETB ist die des Eingangs.
   - `recorded_at`: die Gerätezeit der Erfassung, nur wenn plausibel (höchstens 5 min in der Zukunft, höchstens 72 h alt); Anzeige „offline erfasst 14:32, nachgetragen“ neben der Eingangszeit, auch im PDF.
   - `client_id`: Kennung des Geräts je Eintrag; ein zweiter Versand (Antwort ging verloren) legt nichts doppelt an. Gehört die Kennung zu einem anderen ETB oder Urheber, weist der Server ab.
   - Urheber bleibt die angemeldete Person. Ein offline geschriebener Eintrag geht nur unter dem Namen ein, unter dem er geschrieben wurde; ist jemand anderes angemeldet, bleibt er auf dem Gerät („wartet auf Anmeldung von …“) und geht nach, sobald dieser Nutzer wieder angemeldet ist. Ist die Sitzung abgelaufen, meldet man sich neu an (mit zweitem Faktor), danach geht der Abgleich weiter.
   - Beide Spalten sind nach dem Anlegen unveränderbar (Trigger `journal_entry_fixed`).
   - Konflikte: Das ETB hängt nur an. Ist der Rahmeneinsatz oder Einsatz inzwischen abgeschlossen, bleibt der Eintrag rot im ETB stehen, mit „Text kopieren“ und „Verwerfen“; nichts geht unbemerkt verloren. Der Abschlussdialog erinnert daran, Arbeitsplätze vorher abgleichen zu lassen, und nennt, wer die Live-Verbindung der Lageansicht in den letzten 30 Minuten verloren hat und nicht zurückkam (Spezifikation 27).
   - Nachtrag nach Abschluss (Spezifikation 27, Entscheidung 1 B; Migration 097): Wurde der Eintrag offline **vor** dem Abschluss des Rahmeneinsatzes bzw. Einsatzes erfasst (plausible Gerätezeit) und kommt er höchstens 24 Stunden danach an, nimmt der Server ihn doch noch an. Er bekommt die nächste Nummer, `after_close` (unveränderbar) und die Anzeige „offline erfasst 14:32, nach Abschluss nachgetragen“, auch im PDF; das Archiv bekommt eine weitere Fassung (Spezifikation 11). Nachtragen darf, wer bis zum Abschluss in der Führung eingeteilt war, außerdem Führung und Admin. Ein zweiter Versand eines schon vor dem Abschluss gespeicherten Eintrags wird auch danach als derselbe erkannt. Alles andere bleibt abgewiesen.
4. **Lageansicht ohne Netz:** Ein Service Worker (`public/sw.js`), registriert nur für `/rahmeneinsaetze/`, legt die Lageansicht (`/rahmeneinsaetze/<id>` und `/karte`) bei jedem Laden ab und zeigt ohne Netz die zuletzt geladene. Programmdateien (`/_next/static`) liefert er aus dem Speicher. Eine nie geöffnete Seite zeigt einen kurzen Hinweis. Scheitert nur das Ablegen (Speicher voll), liefert er trotzdem die frische Antwort, nie eine ältere. Ist eine geöffnete Lageansicht älter als 30 s (aus dem Speicher), lädt sie neu, sobald Netz da ist (Spezifikation 27).
5. **Offline-Karte:** Im Ebenen-Panel „Ausschnitt offline speichern“ für die gewählten Kartenstile, Zoom 10 bis 17; nennt vorher die Zahl der Kacheln, höchstens 10.000 (Tagesgrenze des Kachel-Proxys je Konto), lädt höchstens 15 Kacheln je Sekunde (unter dem Minutenbudget), mit Fortschritt und Abbrechen. Zuletzt gesehene Kacheln (bis 3.000) hält der Service Worker zusätzlich.

## Sicherheit

- Der Service Worker gilt nur für `/rahmeneinsaetze/` und legt nur die Lageansicht ab. Patientenprotokoll (`/rahmeneinsaetze/<id>/patienten`, `/patienten`), Mobilansicht (`/m`), Downloads (Archiv, Zwischenstand), Live-Strom und Server-Actions gehen unverändert ans Netz und werden nie abgelegt (Spezifikationen 04, 05, 20: keine Offline-Daten).
- Auf dem Gerät liegen: die Warteschlange (nur ETB-Text, Von, An, Weg, Name), die zuletzt geladene Lageansicht (wie sie ohnehin im Browser war), Programmdateien und Kacheln.
- **Abmelden** löscht alles davon und meldet den Service Worker ab (`/login?abgemeldet`). Liegen noch Einträge in der Warteschlange, fragt „Abmelden“ vorher nach.
- Content-Security-Policy: `worker-src 'self'`.

## Grenzen

- Jedes Gerät puffert für sich: Zwei Plätze im ELW sehen ihre Offline-Einträge erst nach dem Abgleich.
- Eine Seite, die auf dem Gerät nie offen war, geht offline nicht auf; ein Wechsel innerhalb der App (Links) braucht Netz.
- Safari (iPhone/iPad) löscht Speicher einer Website nach einigen Tagen ohne Nutzung; als installierte Web-App seltener.
- Ein Router mit zweiter SIM oder Satellit im ELW bleibt der wirksamste Schutz.

## Später

- Bearbeiten und Annullieren offline.
- Lokaler Server im ELW (siehe verworfene Varianten).
- Offline-Karte für einen gezeichneten **Bereich** statt des sichtbaren Ausschnitts.
