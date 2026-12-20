# 25 Dunkles Design

**Status:** entschieden (Andreas, 08.12.2026, siehe „Entscheidungen“). Etappe 1 (App-Design) und Etappe 2 (Karte grau und gedimmt) umgesetzt; seit 20.12. hat auch die Ansichtslink-Seite (`/view`) den Umschalter (über dem Standard-Ausschnitt-Knopf).

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Begriffe: siehe `UBIQUITOUS_LANGUAGE.md`. Bezug: Spezifikation 17 (Kartenfenster), 21 (Offline-Modus), 22 (UHS-Modul), 23 (Dashboard, hat schon einen Schalter „dunkel“ je Gerät).

## Ziel

Die App soll auch **dunkel** laufen: nachts im ELW und im Fahrzeug, damit der Bildschirm nicht blendet und die Augen dunkeladaptiert bleiben, und für alle, die ihr Gerät ohnehin dunkel eingestellt haben.

## Ausgangslage

- Mantine kann hell und dunkel von Haus aus (`light`, `dark`, `auto`). Die App erzwingt im Root-Layout `defaultColorScheme="light"`.
- Das Dashboard hat bereits einen eigenen Schalter je Gerät (`localStorage`, `data-dark` mit überschriebenen Mantine-Variablen). Das ist eine Insellösung und soll in der neuen Einstellung aufgehen.
- An etwa 20 Stellen stehen feste Farben (Hex/rgb in CSS und TSX), dazu feste Mantine-Farben wie `c="dark.9"` in der Mobilansicht. Die müssen auf Theme-Variablen umgestellt werden, sonst steht dunkle Schrift auf dunklem Grund.
- Karte: basemap.de gibt es als Raster nur **farbig** und **grau**, eine dunkle Variante bietet der Dienst nicht. Luftbild und Relief sind ohnehin Bilder.
- PDFs (ETB, Patientenprotokoll, Einsatzabschluss) entstehen auf dem Server und sind vom Design nicht betroffen. Gedruckt wird im Browser nur das Patientenprotokoll (`window.print()`).

## Vorschlag

### Einstellung

- Drei Möglichkeiten: **Automatisch** (folgt dem Gerät), **Hell**, **Dunkel**. Standard: Automatisch.
- Gemerkt **je Gerät** (`localStorage`, Mantine-Standard), nicht je Konto: Im ELW wechseln die Personen, der Bildschirm bleibt, und am Handy bestimmt ohnehin das Gerät. Das passt zum Dashboard (Spez. 23).
- Umschalter **überall** (Andreas, 08.12.2026): ein kleiner Knopf (Sonne/Mond/Automatisch) auf jeder Seite, auch auf öffentlichen Seiten und auf Geräten mit Funktionskonto.
- Der Dashboard-Schalter wird zur selben Einstellung; ein gespeichertes `dark: true` wird einmalig übernommen.
- Kein Aufblitzen beim Laden: `ColorSchemeScript` setzt das Schema vor dem ersten Zeichnen (ist schon eingebunden, nur der feste Standard fällt weg).

### Farben

- Alle festen Farben auf Mantine-Variablen bzw. `light-dark()` umstellen. Ein Test sucht in `src/` nach neuen festen Farben außerhalb einer Erlaubnisliste (Organisationsfarben der taktischen Zeichen, FMS-Statusfarben, Nadelfarben).
- **Bedeutungsfarben bleiben gleich**: FMS-Status, Nadelfarben der Einsätze, „UHS voll“ rot, Sichtungskategorien (SK I rot, SK II gelb, SK III grün, SK IV blau). Wo der Kontrast auf dunklem Grund nicht reicht, bekommen sie einen hellen Rand, nicht einen anderen Farbton.
- DRK-Rot bleibt Akzentfarbe; Mantine wählt im dunklen Design automatisch eine passende Stufe.
- Kontrast mindestens WCAG AA (4,5 : 1 für Text), geprüft mit axe in den bestehenden Seitentests für beide Designs.

### Lagekarte

- **Grundkarte in Schwarz-Weiß** (Andreas, 08.12.2026): basemap.de liefert die Grundkarte auch als Graustufen-Variante (`de_basemapde_web_raster_grau`). Neue Kachelquelle „Grundkarte grau“ im Kachel-Proxy, wählbar im Ebenen-Menü. Die farbigen taktischen Zeichen heben sich davon besser ab, und die Karte wirkt nachts weniger grell. Sie ist eine **wählbare Darstellung**; das dunkle Design schaltet sie nicht automatisch um.
- Die Karte wird nicht invertiert: Taktische Zeichen sind für hellen Grund gemacht (BBK-Vorgabe, weiße Füllung, Organisationsfarben).
- Die Bedienelemente um die Karte (Leisten, Listen, Popups, Knöpfe) werden dunkel.
- Für die Nacht im ELW zusätzlich ein Schalter **„Karte gedimmt“** im Ebenen-Menü: die Kacheln (nicht die Zeichen) werden per CSS-Filter abgedunkelt (`brightness`), die Zeichen bleiben unverändert. Gemerkt je Gerät.

### Druck

- Gedruckt wird **immer hell** (`@media print` setzt das helle Schema), egal welches Design am Bildschirm läuft.

### Nachtmodus mit Rotlicht

- Ein Rotlicht-Modus (alles in Rot/Schwarz) wäre für Dunkeladaptation ideal, zerstört aber die Bedeutungsfarben (FMS, Sichtung, Organisationsfarben). **Nicht vorgesehen** (Entscheidung 4). Ersatz: dunkles Design plus „Karte gedimmt“ plus Bildschirmhelligkeit am Gerät.

## Etappen

1. **Grundlage:** Einstellung Automatisch/Hell/Dunkel je Gerät, Umschalter, Druck immer hell, Dashboard-Schalter übernommen, feste Farben umgestellt, Farbtest. Alle Seiten außer der Karte sauber dunkel.
2. **Karte und Feinschliff:** Grundkarte grau, Bedienelemente der Lagekarte, „Karte gedimmt“, Kontrast der Bedeutungsfarben, axe-Prüfung in beiden Designs, Durchsicht aller Seiten auf Handy, Tablet, PC.

Keine Migration, keine neue Abhängigkeit.

## Entscheidungen (08.12.2026)

| # | Frage | Entscheidung |
|---|---|---|
| 1 | Zeitpunkt | **Jetzt bauen**, nicht erst nach der Generalprobe. |
| 2 | Standard für neue Geräte | **Automatisch**; Umschalter auf allen Seiten. |
| 3 | Grundkarte grau | **Wählbare Darstellung** im Ebenen-Menü, nicht automatisch im dunklen Design. Dazu „Karte gedimmt“. |
| 4 | Rotlicht-Nachtmodus | Nein. |
| 5 | Je Gerät oder je Konto | Je Gerät. |
| 6 | UHS-Tablet und Patientenprotokoll | Ja, dunkel; Unterschriftenfeld bleibt weiß mit schwarzem Strich. |
| 7 | Eigenes Design im Dashboard | Nein, eine Einstellung je Gerät. |
| 8 | Öffentliche Seiten | Ja, Automatisch; nach Entscheidung 2 auch dort mit Umschalter. |
