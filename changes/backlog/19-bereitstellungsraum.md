# Feature: Bereitstellungsraum

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Begriffe: siehe `UBIQUITOUS_LANGUAGE.md` (Rahmeneinsatz, Stelle, Fahrzeug, Einheit, Gliederung). Bezug: Spezifikation 18 (Reiter „Bereitstellung“).

## Ziel

Ein Bereitstellungsraum nimmt ankommende Fahrzeuge an, hält ihre Daten fest und gibt sie an Einsätze oder in die Entlassung ab. Die Erfassung macht oft eine Kraft vor Ort am Smartphone oder Tablet; die Einsatzleitung sieht im Hauptfenster, was im Raum steht.

## Entscheidungen (01.12.2026)

- Angenommene Fahrzeuge, die nicht in den Stammdaten stehen, werden als **Fremdfahrzeuge dem Rahmeneinsatz zugeordnet**: Sie sind eingesetzt (Pool) und lassen sich Einsätzen zuweisen wie eigene.
- Der Bereitstellungsraum hat eine **eigene, kompakte Ansicht ohne Karte**, nur für die Fahrzeugannahme, gut bedienbar am Smartphone und Tablet. Perspektivisch bekommen UHS eine ähnliche Ansicht.
- Für den normalen Anwender erscheint der Raum im Hauptfenster als Reiter „Bereitstellung“ (Spezifikation 18).

## Entscheidungen (02.12.2026)

- Eine Kraft im Raum darf **ohne volles Konto** erfassen: über ein **Raumkonto**, das nur diesen Bereitstellungsraum sieht und bedient, angemeldet per QR-Code. Das zieht einen schmalen Teil des Helfer-Zugangs (04) vor.
- **Fahrzeugarten werden in den Stammdaten gepflegt**; bei der Annahme ist zusätzlich **freie Eingabe** möglich.
- **Abgang und Zugang werden einzeln protokolliert.** Ein Abgang „in anderen Bereitstellungsraum“ legt dort keine Annahme an; der andere Raum nimmt das Fahrzeug bei Eintreffen selbst an.

## Entscheidungen (03.12.2026): Raumkonto

- **Ein QR-Code meldet genau ein Gerät an.** Er ist nur einmal einlösbar und verfällt nach 30 Minuten ungenutzt; ein zweites Smartphone braucht einen neuen Code. Ein neuer Code macht nur den alten, noch nicht eingelösten ungültig, angemeldete Geräte bleiben angemeldet.
- **Urheber ist das Gerät im Raum.** Annahmen und Abgänge eines Raumgeräts stehen im ETB und im technischen Protokoll unter „BR Nord · Raumgerät 2“, damit sich jede Änderung einem Gerät zuordnen lässt (Security-Audit, Dezember 2026).
- **Angemeldet bis Abmelden, Abschluss oder 12 Stunden Leerlauf.** „Raumgeräte abmelden“ meldet alle Geräte des Raums ab, der Abschluss des Rahmeneinsatzes alle Geräte des Rahmeneinsatzes. Ein Gerät, das 12 Stunden nicht benutzt wurde, gilt als abgemeldet und braucht einen neuen QR-Code (Security-Audit, Dezember 2026).

## Ablauf Raumkonto

1. Führung oder Admin öffnet am Raum (Reiter „Stärke“) **„Raumgeräte … verwalten“** und wählt „QR-Code für ein Smartphone“. Der Dialog zeigt den QR-Code, darunter den Link zum Abtippen und „Gilt bis 10:30 Uhr und nur für ein Gerät“.
2. Das Smartphone öffnet den Link (`/raum/anmelden/<code>`) und sieht „Als Raum-Smartphone für BR Nord anmelden?“ mit einem Knopf. Erst der Knopf löst den Code ein – Link-Vorschauen in Messengern verbrauchen ihn nicht.
3. Danach steht im Browser des Geräts ein eigenes Sitzungs-Cookie (nur Pfad `/raum`, getrennt von Nutzer-Sitzungen), und es landet in der **Raumansicht** `/raum`: Liste im Raum, „Fahrzeug annehmen“, „Abgang“. Kein Weg zur Lageansicht, zu Stammdaten oder anderen Rahmeneinsätzen. Abgangsziel „an Einsatz“ zeigt nur Nummer und Stichwort; „in anderen Raum“ nur die Namen der Räume.
4. Im selben Dialog listet die Führung die Raumgeräte („Raumgerät 2 · angemeldet 09:12 · zuletzt 10:03“) und kann **alle abmelden**. Abmelden, 12 Stunden Leerlauf, ein ungültiger Code oder ein abgeschlossener Rahmeneinsatz führen das Gerät auf „Nicht mehr angemeldet“ mit dem Hinweis, einen neuen QR-Code zu holen.
5. Das technische Protokoll hält fest: Code erzeugt (von wem), Gerät angemeldet, Geräte abgemeldet.

## Begriffe

- **Bereitstellungsraum**: eine Stelle des Rahmeneinsatzes (wie eine UHS), Art „Bereitstellungsraum“, mit Name und optional Kartenzeichen. In der Vorbereitung anlegbar.
- **Fremdfahrzeug**: ein Fahrzeug im Rahmeneinsatz ohne Eintrag in den Stammdaten (z. B. Feuerwehr, anderer Kreisverband). Existiert nur in diesem Rahmeneinsatz.
- **Annahme / Abgang**: Eintreffen eines Fahrzeugs im Raum bzw. sein Verlassen.

## Anforderungen

### Annahme
- Felder: **Funkrufname** (Pflicht), **Fahrzeugart** (Pflicht, Auswahl aus den Fahrzeugarten der Stammdaten oder freie Eingabe), **Organisation/Gliederung** (Freitext mit Vorschlägen aus den Stammdaten), **Besatzung** F/UF/E (G gerechnet), **Eintreffen** (vorbelegt mit jetzt, änderbar, Europe/Berlin), **Fahrzeugführer/Ansprechpartner** und **Telefon** (optional), **Bemerkung** (optional).
- Steht der Funkrufname in den Stammdaten, schlägt die Maske das Fahrzeug vor und übernimmt Typ, Gliederung und Standardbesatzung; es wird dann als eigenes Fahrzeug eingesetzt, nicht als Fremdfahrzeug.
- Ist das Fahrzeug schon im Rahmeneinsatz eingesetzt (z. B. aus einem Einsatz zurück), wird es nicht doppelt angelegt, sondern nur als „im Raum“ angenommen.
- Annahme legt (falls nötig) das Fahrzeug im Rahmeneinsatz an, setzt es in den Pool mit Status 2 und vermerkt **„Rotkreuz Steinheim 83-1 im Bereitstellungsraum Nord eingetroffen“** im ETB des Rahmeneinsatzes; Details ins technische Protokoll.

### Abgang
- Je Fahrzeug im Raum: **„Abgang“** mit Zeit (vorbelegt jetzt) und Ziel: **an Einsatz** (Auswahl „E 3 …“, weist das Fahrzeug zu), **in anderen Bereitstellungsraum** (nur Vermerk, der Zielraum nimmt selbst an), **aus dem Einsatz entlassen** (löst das Fahrzeug aus dem Rahmeneinsatz heraus) oder Freitext.
- Weist die Einsatzleitung ein Fahrzeug im Raum einem Einsatz zu, gilt das als Abgang an diesen Einsatz.
- ETB-Eintrag je Abgang, z. B. „… Bereitstellungsraum Nord verlassen, an Einsatz 3“.

### Ansicht des Raums (Smartphone, Tablet)
- Eigene Seite je Bereitstellungsraum, ohne Karte: oben **„Fahrzeug annehmen“** (Formular, groß, wenige Felder sichtbar, Rest aufklappbar), darunter **„Im Raum“** mit Verweildauer und Besatzung, darunter **„Abgerückt“** (einklappbar).
- Kopf: Name des Raums, Anzahl Fahrzeuge und Stärke im Raum (0/1/3/4).
- Zugriff für Admin, Führung und Mitarbeit (zugewiesen) sowie für das Raumkonto dieses Raums.
- **Bewusst so entschieden (Security-Audit, Dezember 2026):** Mitarbeit und Raumgeräte dürfen Fahrzeuge im Raum annehmen (einsetzen) und mit Abgang „aus dem Einsatz entlassen“ herauslösen. Das ist die Arbeit vor Ort im Raum und soll ohne Führung möglich bleiben; jede Annahme und jeder Abgang steht mit Urheber im ETB und im technischen Protokoll.

### Raumkonto
- Führung oder Admin erzeugt je Bereitstellungsraum ein Raumkonto und zeigt dessen **QR-Code** an; Scannen meldet das Gerät an und öffnet direkt die Raumansicht.
- Das Raumkonto sieht nur diesen Raum: annehmen, Abgang erfassen, Liste im Raum. Keine Lagekarte, kein ETB, keine anderen Einsätze; als Abgangsziel „an Einsatz“ nur Nummer und Stichwort.
- Der QR-Code lässt sich neu erzeugen (alter verfällt) und das Konto sperren; mit dem Abschluss des Rahmeneinsatzes erlischt es.
- ETB-Einträge und technisches Protokoll des Raumkontos tragen Raum und Gerät als Urheber („BR Nord · Raumgerät 2“).

### Im Hauptfenster
- Reiter „Bereitstellung“ (Spezifikation 18): je Raum die Fahrzeuge im Raum mit Eintreffen und Verweildauer, Annehmen und Abgang auch von hier. Fahrzeuge im Raum sind in der Disposition als „im BR Nord“ gekennzeichnet und lassen sich per Ziehen einem Einsatz zuweisen.
- Auf der Lagekarte trägt das Kartenzeichen des Raums die Zahl der Fahrzeuge im Raum.

### Datenmodell (Skizze)
- `operation_vehicles.vehicle_id` wird nullable: Fremdfahrzeuge haben keine Stammdaten; Funkrufname, Typ, Gliederung und Besatzung stehen schon als Momentaufnahme in der Zeile. Eindeutigkeit des Funkrufnamens je Rahmeneinsatz unter den eingesetzten Fahrzeugen.
- Neue Tabelle `staging_stays` (Aufenthalt): Raum (Stelle), Fahrzeug im Rahmeneinsatz, eingetroffen, abgegangen, Ziel (Art + Einsatz/Raum/Freitext), Ansprechpartner, Telefon, Bemerkung, Urheber. Nicht löschbar wie alles andere.
- Stellen bekommen eine Art (`uhs`, `bereitstellungsraum`, …).
- Fahrzeugarten werden eine Stammdatenliste (`vehicle_types`) statt der festen Liste im CHECK von `vehicles.vehicle_type`; bestehende Werte werden übernommen. Die Momentaufnahme in `operation_vehicles` bleibt Text, damit freie Eingaben möglich sind.
- Raumkonten: Tabelle `room_devices` je Stelle: Hash des Einmal-Codes mit Ablauf, nach dem Einlösen Hash des Sitzungs-Tokens, laufende Nummer („Raumgerät 2“), angelegt von/um, angemeldet um, zuletzt benutzt, abgemeldet von/um. Keine Nutzerzeile, keine Rolle in `users`; jede Raum-Action prüft Sitzung, Raum und Status des Rahmeneinsatzes selbst. Nicht löschbar.

## Sicherheit und Datenschutz

- Das Raumkonto ist serverseitig auf seinen Raum beschränkt (jede Action und Route prüft das), nicht nur in der Oberfläche. Der QR-Token ist lang, nur einmal einlösbar und läuft ab.
- Telefonnummer und Name des Ansprechpartners erscheinen nicht in Ansichtslinks und nicht im ETB-Text, nur in der Raumansicht und im Archiv.
- Eingaben mit denselben Prüfungen wie andere Actions; Abgang und Annahme sind serverseitig gegen Doppelungen gesichert.

## Akzeptanzkriterien

- Ein Fremdfahrzeug lässt sich am Smartphone in wenigen Schritten annehmen; danach steht es im Pool des Rahmeneinsatzes, im Raum und im ETB.
- Ein Fahrzeug aus den Stammdaten wird beim Annehmen erkannt und nicht als Fremdfahrzeug angelegt.
- Abgang an einen Einsatz weist das Fahrzeug zu; „entlassen“ löst es heraus.
- Das PDF/A-Archiv enthält je Bereitstellungsraum die Liste der Aufenthalte.
- Ein Raumkonto meldet sich per QR an, nimmt Fahrzeuge an und erfasst Abgänge, kommt aber an nichts anderes im Rahmeneinsatz heran.
- Fahrzeugarten lassen sich in den Stammdaten pflegen; die Annahme bietet sie an und erlaubt freie Eingabe.
- Tests für Annahme (Stammdaten, Fremdfahrzeug, schon eingesetzt), Abgang (alle Ziele), Rechte, Raumansicht am schmalen Bildschirm und ETB-Einträge.

## Offene Fragen

- keine
