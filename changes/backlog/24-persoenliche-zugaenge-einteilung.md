# 24 Persönliche Zugänge und Einteilung

**Status:** Vorschlag, offene Fragen unten. Nicht umsetzen, bevor sie entschieden sind.

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Begriffe: siehe `UBIQUITOUS_LANGUAGE.md` (Rahmeneinsatz, Einsatz, Rolle, Mitarbeit, Zuweisung, Eingesetztes Fahrzeug, Besatzung, Stelle, UHS, Bereitstellungsraum, Raumgerät, UHS-Gerät, Helfergerät, Ansichtslink). Bezug: Spezifikation 02 (Rollen, 2FA, Passkeys, Einrichtungslink), 03 (Ansichtslinks), 04 (Helfer-Zugang per QR, zurückgestellt; wird hiermit abgelöst), 06 (Besatzung), 15 (Dienstvorbereitung), 18 (Hauptfenster), 19 (Raumgerät), 20 (UHS- und Helfergerät, Helfer über das Fahrzeug), 22 (UHS-Modul), 23 (Dashboard, Etappe 3 Anzeigegerät).

## Ziel

Jeder, der mit der Anwendung arbeitet, arbeitet mit einem **persönlichen Konto**. Die Führung **teilt Personen ein**: auf ein Fahrzeug, einen Trupp ohne Fahrzeug, eine UHS, einen Bereitstellungsraum oder in die Führung. Was eine Person in einem Dienst sieht und darf, folgt aus ihrer Einteilung. Ein Helfer, der nicht eingeteilt ist, sieht keinen Einsatz.

Andreas' Linie (06.12.2026):

- Helfer melden sich idealerweise **beim Dienst als Helfer** an. Sie sind vorab bekannt, also auch **vorher per Einladung** (Mail oder Einmallink).
- Die **Einteilung auf Fahrzeuge** fällt im Zweifel am Morgen oder flexibel.
- Nutzung **im Browser oder als PWA**. Eine **Benachrichtigung** über die App wäre ideal, ersetzt aber **keine Alarmierung** über die normalen Wege.
- Ein **Registrierungs-QR** ist sinnvoller als ein QR für den Zugriff. Ein **Dashboard-QR** ist am wenigsten sinnvoll.
- **UHS** heißt Patientendaten: nur gegen **Einladung und festes Konto**. Für den Bereitstellungsraum gilt eher dasselbe.
- **Funktionskonten** (z. B. „EENordUHS“) sind möglich, unabhängig davon, dass grundsätzlich mit persönlichen Konten gearbeitet wird. EDP arbeitet ebenfalls mit festen Konten.

## Ausgangslage

Heute gibt es fünf Wege in die Anwendung, jeder mit eigenem Code, eigener Sitzung und eigenem Widerruf:

| Weg | Tabelle | Für wen | Anmeldung |
|---|---|---|---|
| Konto | `users` (+ `frame_operation_members` für Mitarbeit) | Admin, Führung, Mitarbeit, Einsatzleiter mobil | Passwort + TOTP oder Passkey |
| Ansichtslink | `view_links` | Externe (Leitstelle, Behörde) | Link, nur Lagekarte lesend |
| Raumgerät | `room_devices` | Smartphone im Bereitstellungsraum | QR-Code, eine Sitzung je Gerät |
| UHS-Gerät | `patient_devices` (`uhs`) | Tablet der UHS | QR-Code, PIN-Sperre, Name je Eintrag |
| Helfergerät | `patient_devices` (`helfer`) | Handy eines Helfers | QR-Code, Name getippt, Fahrzeug fest (Migration 080) |

Folgen: Ein Helfer ist nur ein getippter Name auf einem Gerät. Die Einteilung hängt nur am Helfergerät (`patient_devices.frame_operation_vehicle_id`), die Besatzung eines Fahrzeugs ist nur eine Zahl, UHS und Bereitstellungsraum kennen ihr Personal nicht. Wer morgen wieder kommt, scannt wieder einen QR-Code.

## Grundsatz: Person und Gerät trennen

- Eine **Person** hat ein **Konto**, meldet sich selbst an und steht mit ihrem Namen als Urheber. Ihre Rechte in einem Dienst folgen aus ihrer **Einteilung**.
- Ein **ortsfestes Gerät** (UHS-Tablet, Tablet im Bereitstellungsraum, Fernseher im ELW) ist ein **Funktionskonto**: dauerhaft eingerichtet, keiner Person gehörend, je Dienst einer Stelle zugeteilt. Wer es bedient, entsperrt es mit seiner persönlichen PIN.
- **Ansichtslinks** bleiben, wie sie sind: Sie sind für Externe ohne Konto gedacht, nicht für Helfer.

## Begriffe (neu)

- **Helfer** (`helfer`): neue **Rolle** für Personen, die in Diensten mitarbeiten. Ohne Einteilung sieht ein Helfer nur seine Startseite.
- **Festes Konto** / **vorläufiges Konto**: Ein festes Konto ist eingeladen oder von Admin bzw. Führung übernommen. Ein vorläufiges Konto hat sich der Helfer per Registrierungs-QR beim Dienst selbst angelegt; es gilt nur für diesen Dienst, bis es jemand übernimmt.
- **Einladung** (`invitation`): Einmallink zum Anlegen des Zugangs (Passwort, wahlweise Passkey), per Mail verschickt oder als Link bzw. QR-Code weitergegeben. Verallgemeinert den Einrichtungslink aus Spez. 02.
- **Registrierungs-QR** (`registration_code`): QR-Code eines Rahmeneinsatzes, mit dem sich Helfer vor Ort selbst ein vorläufiges Konto anlegen und als anwesend melden.
- **Einteilung** (`assignment`): wer in einem Rahmeneinsatz von wann bis wann wo eingesetzt ist (Fahrzeug, Trupp, UHS, Bereitstellungsraum, Führung) und in welcher Funktion (Führer, Unterführer, Helfer). Nur anhängen; ein Wechsel beendet die alte und beginnt eine neue.
- **Anwesend**: eine Person, die sich für den Dienst gemeldet hat, aber noch nicht eingeteilt ist.
- **Trupp**: eine Einheit ohne Fahrzeug (Fußstreife, Radstreife), im Rahmeneinsatz wie ein Fahrzeug alarmierbar.
- **Funktionskonto** (`function_account`): Konto ohne Person für ein ortsfestes Gerät, Arten UHS, Bereitstellungsraum, Anzeige.
- **Fahrzeug-QR**: fester QR-Code je Fahrzeug der Stammdaten, als Aufkleber im Fahrzeug, zum Selbst-Einteilen.

## Vorschlag

### Wie Helfer zu einem Konto kommen

1. **Einladung vorab** (Admin oder Führung, Seite „Helfer“ in der Datenversorgung): Name, Gliederung, optional E-Mail. „Einladen“ verschickt den Link per Mail (bestehender SMTP-Versand aus PR 134) oder zeigt ihn als Link und QR-Code zum Weitergeben (Messenger, ausgedruckt). Der Link gilt 7 Tage, einmal. Der Helfer setzt damit ein **Passwort** (wahlweise gleich einen Passkey) und ist fertig. Ergebnis: festes Konto.
2. **Registrierung beim Dienst** (Registrierungs-QR): Die Führung zeigt am Rahmeneinsatz „Registrierungs-QR“ (am Bildschirm, ausgedruckt am ELW). Der Helfer scannt, gibt Vor- und Nachname und Gliederung ein, wählt Nutzername und Passwort und ist **anwesend** in diesem Dienst. Das Konto ist **vorläufig**. Die Führung sieht „Neu registriert: Max Muster, OV Steinheim“ und kann übernehmen (wird fest), zusammenführen (die Person hat schon ein Konto) oder ablehnen.
   - Der Code gilt bis zum Ende des Rahmeneinsatzes, optional kürzer, und ist widerrufbar. Ein abgelaufener Code zeigt eine neutrale Meldung.
   - Ein vorläufiges Konto, das niemand übernimmt, wird 7 Tage nach Ende des Dienstes deaktiviert; der Name bleibt als Urheber wie bei jedem gelöschten Konto (Spez. 02).
3. **Wer schon ein Konto hat**, meldet sich mit Passwort oder Passkey an. Passwort vergessen: neuer Einmallink von der Führung (wie heute der Einrichtungslink).

### Nutzername und vorab angelegte Helfer

Festes Namensschema (Andreas, 06.12.2026), damit Helfer **schon vorab eingeteilt** werden können, auch wenn sie noch kein Konto eingerichtet haben:

- **Nutzername = Kürzel der Gliederung + Vorname + Nachname**, ohne Leerzeichen: „STMVicoVogelgesang“ (Vico Vogelgesang, OV Steinheim), „GROStefanKoch“ (Stefan Koch, OV Großbottwar). Gilt für Helfer und Funktionskonten („STMUHSTablet1“), **nicht für Admins**.
- Die **Gliederungen in den Stammdaten bekommen ein Kürzel** (2–4 Großbuchstaben, eindeutig, z. B. STM, GRO, MAN). Ohne Kürzel kann man für eine Gliederung keine Helfer anlegen.
- Der Name wird **vom System gebildet**, nicht getippt: Umlaute und ß werden umgeschrieben (ä → ae, ß → ss), Bindestriche, Leerzeichen und Apostrophe fallen weg, jeder Namensteil beginnt groß („Anna-Lena Müller-Lüdenscheidt“ → „STMAnnaLenaMuellerLuedenscheidt“). Groß- und Kleinschreibung spielt bei der Anmeldung wie heute keine Rolle. Gibt es den Namen schon, hängt eine Ziffer an („STMMaxMuster2“).
- **Angezeigt wird der richtige Name** (Andreas, 06.12.2026), nicht der Nutzername: im ETB, im technischen Protokoll, im Patientenprotokoll, an Fahrzeug, UHS und Einteilungstafel steht „Stefan Koch (GRO)“ bzw. „Vico Vogelgesang (STM)“. Als Urheber wird dieser Anzeigename wie heute als Momentaufnahme gespeichert, damit alte Einträge stimmen, auch wenn sich Name oder Gliederung später ändern. Konten ohne Schema (Admins, bestehende Konten) zeigen ihren hinterlegten Namen, ohne Kürzel, wenn keine Gliederung gesetzt ist.
- Der Nutzername **bleibt**, wenn jemand die Gliederung wechselt oder heiratet; der angezeigte Name und die Gliederung ändern sich, der Nutzername nur auf Wunsch durch einen Admin.
- **Vorab anlegen:** Admin oder Führung legt Helfer mit Vorname, Nachname und Gliederung an (einzeln oder als Liste zum Einfügen). Die Person hat damit einen Eintrag im Zustand **„ohne Zugang“**: Sie lässt sich einteilen und erscheint mit Namen an Fahrzeug, UHS und Bereitstellungsraum, kann sich aber nicht anmelden.
- **Zugang holen:** Die Einladung gilt für genau diesen Eintrag. Wer sich per Registrierungs-QR registriert und dabei denselben Nutzernamen ergibt, wird dem vorab angelegten Eintrag zugeordnet, **sobald die Führung bestätigt**, dass es diese Person ist (sonst könnte sich jeder unter einem fremden Namen in eine fremde Einteilung setzen). Bis dahin ist das Konto vorläufig. Hat der Eintrag schon einen Zugang, heißt es „Dieses Konto gibt es schon, bitte anmelden“.
- **Grundsatz bleibt:** Wer mit der Anwendung arbeitet, braucht einen eigenen Zugang. Vorab eingeteilt sein heißt nur, dass der Name schon auf dem Fahrzeug steht.

### Anmeldung

- **Passwort reicht in der Regel** (Andreas, 06.12.2026). Helfer melden sich mit Nutzername und Passwort an; die bestehenden Regeln gelten (Liste geleakter Passwörter, Kontosperre, bekannte Geräte). Ein **Passkey ist freiwillig** und wird angeboten („Schneller anmelden mit Fingerabdruck“).
- **Zweiter Faktor nur, wo jemand fremde Patientendaten lesen kann** (Andreas, 06.12.2026): Wer in einem Rahmeneinsatz als **Helfer auf einem Fahrzeug oder Trupp** oder als **UHS-Helfer** eingeteilt ist, legt Patientenprotokolle **auch ohne zweiten Faktor** an, weil sein Lesezugriff eng begrenzt ist (Fahrzeug: nur eigene, bis 20 Minuten nach Übergabe oder Abschluss, Spez. 20; UHS-Helfer: siehe „UHS: Helfer und Leitung“). Das ändert Entscheidung 18 aus Spez. 20 für diesen Fall. Für alle anderen Zugriffe auf Patientendaten bleibt sie:
  - **Ohne zweiten Faktor:** Mein Dienst, Einteilung, Bereitstellungsraum, Fahrzeug/Trupp einschließlich eigener Patientenprotokolle, UHS-Helfer, Führung ohne Mitlesen.
  - **Mit zweitem Faktor:** UHS-Leitung, Mitlesen in der Führung, Ablage, Patientenauskunft. Die App fragt beim ersten Zugriff nach dem zweiten Faktor (**Schritt nach oben**, ohne neue Anmeldung). Hat die Person noch keinen, richtet sie ihn dort ein: am einfachsten einen **Passkey** (ein Fingerabdruck, zählt als beide Faktoren), sonst TOTP. Danach gilt die Sitzung als „mit zweitem Faktor“, bis sie endet.
  - Maßgeblich ist die **Einteilung im jeweiligen Rahmeneinsatz**, nicht das Konto: Dieselbe Person kann heute Helfer auf dem RTW sein (Passwort genügt) und morgen UHS-Leitung (zweiter Faktor).
- Sitzung 12 Stunden wie in der Mobilansicht.
- Admin und Führung bleiben wie heute (zweiter Faktor Pflicht). Die Einstellung „2FA für alle“ gilt auch für Helfer, wenn sie jemand einschaltet.

### Was ein Helfer sieht

Nach der Anmeldung landet ein Helfer auf **„Mein Dienst“** (`/h`), schlank für das Handy:

- **Nicht eingeteilt:** „Du bist gerade nicht eingeteilt.“ Läuft ein Dienst, für den er registriert oder eingeladen ist, steht dort „Ich bin da“; das meldet ihn als anwesend. Kein Einsatz, keine Lage.
- **Auf Fahrzeug oder Trupp:** Funkrufname, Kollegen mit Funktion, der Einsatz, dem das Fahrzeug gerade zugewiesen ist (Nummer, Stichwort, Adresse), groß **„Patient zu Einsatz erfassen“**, klein „Patient ohne Einsatz erfassen“ (wie heute auf dem Helfergerät, Spez. 20), die Notiz des Rahmeneinsatzes (Funkkanäle, Treffpunkt, Spez. 23).
- **Im Bereitstellungsraum:** die Raumansicht (Spez. 19) unter seinem Namen.
- **In der UHS:** Belegungstafel und Protokolle der UHS (Spez. 22), je nach Funktion als UHS-Helfer oder UHS-Leitung (siehe unten), nur mit festem Konto.

### UHS: Helfer und Leitung

In einer UHS arbeiten oft sehr viele Helfer (Andreas, 06.12.2026). Deshalb unterscheidet die Einteilung in eine UHS zwei Funktionen: wer nur **anlegt und versorgt** und wer **verwaltet**. Der Zugriff hängt an der Einteilung und **endet mit ihr**; so entsteht von selbst, was EDP mit temporären UHS-Nutzern löst: Während des Dienstes kommt jeder in der UHS an die Daten, danach nicht mehr.

| | UHS-Helfer | UHS-Leitung |
|---|---|---|
| Belegungstafel, Patienten aufnehmen, Protokolle anlegen und weiterschreiben, verlegen, übergeben, abschließen | ja | ja |
| Offene Protokolle der UHS lesen | ja, solange eingeteilt | ja |
| Abgeschlossene oder übergebene Protokolle der UHS lesen | nur bis 20 Minuten danach (wie Fahrzeug) | alle, solange der Rahmeneinsatz läuft |
| Bereiche pflegen (Spez. 22), Helfer in die eigene UHS einteilen, Funktionskonto der UHS sperren | nein | ja |
| Zweiter Faktor | nein | ja (Schritt nach oben) |

- **Ende des Zugriffs:** Endet die Einteilung (Wechsel, Austragen) oder der Rahmeneinsatz, sieht die Person sofort nichts mehr aus der UHS, auch offene Live-Verbindungen enden. Nach dem Rahmeneinsatz lesen nur noch Führung und Admin (wie bisher).
- **Jeder Lesezugriff** steht wie bisher im Lesezugriffs-Protokoll, mit Person und Funktion.
- Am **UHS-Tablet** (Funktionskonto) gilt die Funktion der Person, die es entsperrt hat.
- **In der Führung:** die volle Lageansicht des Rahmeneinsatzes mit den Rechten der heutigen Mitarbeit, nur mit festem Konto.
- Mehrere Einteilungen gleichzeitig gibt es nicht; wer wechselt, wechselt.

### Einteilung

- **Wer teilt ein:** Admin und Führung, in der Dienstvorbereitung (vorab planen) und im laufenden Dienst (jederzeit umsetzen). Dazu kann sich ein Helfer **per Fahrzeug-QR selbst** auf ein Fahrzeug oder einen Trupp einteilen (siehe Frage 6). In UHS und Führung teilt nur die Führung ein.
- **Einteilungstafel** in der Lageansicht (neuer Reiter „Einteilung“ im Hauptfenster, Spez. 18, und in der Vorbereitung): Spalten **Anwesend**, **Führung**, je Fahrzeug bzw. Trupp, je UHS, je Bereitstellungsraum. Personen per Ziehen oder Auswahl umsetzen, Funktion am Namen (F / UF / H).
- **Darstellung an allen Stellen:** Fahrzeugkarte zeigt die Besatzung mit Namen („Muster (UF), Beispiel, Test“), UHS und Bereitstellungsraum zeigen ihr Personal, die Stärke-Summe kennt Eingeteilte und Gemeldete. Mobilansicht und Dashboard zeigen nur Zahlen (Dashboard-Baustein „Einteilung“ später).
- **Besatzung aus der Einteilung:** Sind Personen auf ein Fahrzeug eingeteilt, ergibt sich die Besatzung F/UF/E/G aus ihren Funktionen; die manuelle Zahl bleibt für Fahrzeuge ohne eingeteilte Personen (Fremdfahrzeuge).
- **Protokoll:** Jede Einteilung und jeder Wechsel steht mit Zeit und Urheber im technischen Einsatzprotokoll. Das Archiv-PDF bekommt eine **Einteilungsliste** (wer wann wo). Ins ETB kommt nur die Besatzungsänderung wie heute.
- **Trupp ohne Fahrzeug:** „Trupp anlegen“ im Rahmeneinsatz (Name, optional Funkrufname). Technisch eine Zeile in `frame_operation_vehicles` ohne Stammdaten-Fahrzeug und mit Art „Trupp“, wie ein Fremdfahrzeug. Damit ist er alarmierbar, hat Status und erscheint in der Disposition, ohne neuen Mechanismus.

### Funktionskonten für ortsfeste Geräte

- Admin legt Funktionskonten einmal an, z. B. „EENord UHS-Tablet 1“, „EENord BR-Tablet“, „ELW-Anzeige“. Eingerichtet wird das Gerät per Einmallink, am besten mit einem Passkey **auf dem Gerät**; ein UHS-Tablet braucht wegen der Patientendaten immer einen zweiten Faktor (Passkey oder Passwort + TOTP). Es bleibt über Dienste hinweg eingerichtet.
- Je Rahmeneinsatz teilt die Führung das Funktionskonto einer Stelle zu (UHS 1, BR Nord) oder als Anzeige. Ohne Zuteilung zeigt es „Nicht zugeteilt“.
- **UHS-Tablet:** PIN-Sperre wie heute. Entsperrt wird mit **Name aus der Liste der in diese UHS eingeteilten Personen und deren persönlicher Geräte-PIN** (vom Helfer im eigenen Konto gesetzt). Damit steht der richtige Name am Eintrag, ohne Tippen und ohne Raten.
- **Anzeige:** zeigt nur das Dashboard (Spez. 23), nichts bearbeiten. Ersetzt die geplante Etappe 3 dort (Anzeigegerät per QR entfällt).
- Funktionskonten haben keine Rechte außerhalb ihrer Zuteilung. Die PIN am UHS-Tablet ersetzt nicht den zweiten Faktor des Geräts, sie sagt nur, wer gerade bedient.

### Benachrichtigungen (optional)

- **Web Push**, vom Helfer selbst eingeschaltet („Benachrichtigungen erlauben“), je Gerät abschaltbar.
- Anlässe: **Alarmierung des eigenen Fahrzeugs oder Trupps** (Zuweisung an einen Einsatz), **Einteilung geändert**, in der UHS **Patient angekündigt**.
- Inhalt bewusst knapp, z. B. „Neuer Einsatz für RTW 1/83-1“; Stichwort, Adresse und Patientendaten erst nach dem Öffnen. Grund: Die Nachricht läuft über die Push-Dienste von Apple, Google bzw. Mozilla (Inhalt verschlüsselt, aber Zeitpunkt und Empfänger sichtbar).
- Überall, wo man sie einschaltet, steht: **„Ersetzt keine Alarmierung. Zustellung nicht garantiert.“** Kein Quittieren, kein Rückkanal.
- Technik: VAPID-Schlüssel (in den Dienst-Schlüsseln aus PR 115), Bibliothek für Web Push, ein **eigener, schmaler Service Worker nur für Push** (Bereich `/h/`, ohne Fetch-Handler und ohne Cache), damit die Regel „keine Offline-Daten“ aus Spez. 05 und 20 gilt.
- iPhone: Push nur, wenn der Helferbereich **zum Home-Bildschirm hinzugefügt** ist (iOS 16.4+, Declarative Web Push ab iOS 18.4); im normalen Safari-Tab gibt es keinen Push. Android: auch im Browser.

### Browser oder PWA

- Alles funktioniert **im Browser**. Der Helferbereich ist zusätzlich als **PWA installierbar** (eigenes Manifest mit Start `/h`, Name „Einsatz Helfer“); „Mein Dienst“ zeigt einen Hinweis „Zum Home-Bildschirm hinzufügen“, auf dem iPhone mit dem Zusatz, dass nur so Benachrichtigungen ankommen.

### Ablösung der bisherigen Wege

| Bisher | Wird | Übergang |
|---|---|---|
| Helfergerät (`patient_devices`, `helfer`) | persönliches Konto + Einteilung Fahrzeug/Trupp | parallel bis Etappe 3, dann keine neuen Codes |
| UHS-Gerät (`patient_devices`, `uhs`) | Funktionskonto UHS + persönliche Geräte-PIN | parallel bis Etappe 3 |
| Raumgerät (`room_devices`) | Helfer mit Einteilung BR oder Funktionskonto BR | parallel bis Etappe 3 |
| Mitarbeit + Zuweisung (`frame_operation_members`) | Helfer mit Einteilung Führung | Migration: Konten werden Helfer, offene Zuweisungen werden Einteilungen „Führung“ |
| Einrichtungslink EL mobil (`passkey_setup_links`) | allgemeiner Einmallink (Einladung, neues Gerät) | gleiche Tabelle, erweitert |
| Ansichtslink (`view_links`) | bleibt | – |
| Dashboard-Etappe 3 (Anzeigegerät per QR) | Funktionskonto Anzeige | entfällt dort |

- Eine Einstellung **„QR-Geräte erlauben“** (Standard an) hält die alten Wege bis Etappe 3 offen; danach steht sie auf aus, und nach zwei Diensten ohne Nutzung fällt der Code weg. Die Tabellen bleiben, weil Geräte als Urheber in ETB, technischem Protokoll und Patientenprotokollen stehen.
- Patientenprotokolle nennen als Urheber künftig das Konto: „Max Muster (STM) · RTW 1/83-1“ bzw. „UHS 1 · UHS-Tablet 1 · Max Muster (STM)“. Die Tabellen im Schema `patient`, die heute auf ein Gerät zeigen (z. B. `record_holders`, `record_placements`), bekommen dafür eine Spalte für das Konto; alte Einträge bleiben unverändert.
- Der Pfad `/h` aus Spez. 04 wird der Helferbereich. Die Sonderregel „nur `/h` und `/m` öffentlich“ aus `00-uebersicht.md` trifft heute nicht mehr zu (der Server ist ganz über Caddy erreichbar); jeder Bereich sichert sich selbst ab.

### Datenschutz

- Gespeichert je Person: Vor- und Nachname, Gliederung, optional E-Mail, Passkeys, Geräte-PIN (Hash), Benachrichtigungs-Abos, Einteilungen. Keine Telefonnummer, keine Qualifikation in Etappe 1.
- Einteilungen gehören zur Einsatzdokumentation und bleiben mit dem Rahmeneinsatz erhalten; beim Löschen eines Kontos bleibt der Name als Text (Regel aus Spez. 02).
- Die Datenschutzerklärung bekommt einen Abschnitt zu Helferkonten, Einteilung und Web Push (Empfänger: Push-Dienste der Betriebssysteme).

## Etappen

1. **Konten für Helfer:** Rolle Helfer, Kürzel je Gliederung, Nutzername nach Schema, Helfer vorab anlegen (ohne Zugang), Seite „Helfer“ (einladen, übernehmen, deaktivieren) für Admin und Führung, Einladung per Mail oder Einmallink/QR, Registrierungs-QR je Rahmeneinsatz mit Übernahme, Anmeldung per Passwort (Passkey freiwillig), zweiter Faktor als Schritt nach oben vor Patientendaten, „Mein Dienst“ mit „Ich bin da“. Migration **085**.
2. **Einteilung:** Tabelle der Einteilungen, Einteilungstafel in Vorbereitung und Lageansicht, Trupps, Besatzung aus der Einteilung, Namen an Fahrzeug/UHS/BR, Fahrzeug-QR, „Mein Dienst“ mit Fahrzeug und Patientenprotokoll über das Konto, Mitarbeit geht in Helfer + Einteilung Führung auf, Einteilungsliste im Archiv.
3. **Funktionskonten:** UHS-Tablet, BR-Tablet, Anzeige; Geräte-PIN je Person; Einstellung „QR-Geräte erlauben“ auf aus.
4. **Benachrichtigungen:** Web Push, PWA-Hinweis.

Später: Import aus HiOrg-Server, Qualifikationen (SanH, RS, NotSan, Gruppenführer) als Hilfe bei der Einteilung, Helferstunden aus den Einteilungen, Status vom Handy.

## Offene Fragen

Jeweils mit Empfehlung. Andreas entscheidet.

1. **Rollenmodell.** Neue Rolle **Helfer**; geht die heutige **Mitarbeit** darin auf (Helfer mit Einteilung „Führung“), oder bleibt Mitarbeit als eigene Rolle neben Helfer?
   *Empfehlung:* Mitarbeit geht in Helfer auf. Eine Person, eine Rolle, die Einteilung entscheidet; bestehende Mitarbeit-Konten werden Helfer, offene Zuweisungen Einteilungen. Einsatzleiter mobil bleibt vorerst.
2. **Wege zum Konto.** Einladung (Mail oder Einmallink/QR) **und** Registrierungs-QR beim Dienst?
   *Empfehlung:* beide. Einladung für die Stammhelfer, Registrierungs-QR für alle, die (noch) keine Einladung haben.
3. **Vorläufige Konten.** Was darf ein selbst registriertes, noch nicht übernommenes Konto?
   *Empfehlung:* Fahrzeug, Trupp und Bereitstellungsraum, einschließlich Patientenprotokoll auf dem Fahrzeug (wie heute das Helfergerät). **UHS und Führung nur mit festem Konto** (Einladung oder Übernahme durch Führung). Nicht übernommen → 7 Tage nach Dienstende deaktiviert.
4. **Anmeldung.** Entschieden (Andreas, 06.12.2026): Passkey keine Pflicht, Passwort reicht in der Regel. Helfer auf Fahrzeug oder Trupp legen Patientenprotokolle auch ohne zweiten Faktor an, weil ihr Lesezugriff auf die eigenen Protokolle begrenzt ist; das gilt auch für UHS-Helfer (Andreas, 06.12.2026: „wer nur anlegt und wer verwaltet“), deren Zugriff mit der Einteilung endet. UHS-Leitung, Mitlesen, Ablage und Auskunft verlangen ihn weiter (Schritt nach oben).
5. **Wer teilt ein, und wann.** Vorab in der Vorbereitung und jederzeit im Dienst durch Admin und Führung?
   *Empfehlung:* ja, beides; dazu Mitarbeit mit Einteilung Führung (ELW) für Fahrzeuge, Trupps und BR, nicht für UHS und Führung.
6. **Fahrzeug-QR.** Fester Aufkleber je Fahrzeug, mit dem sich ein Helfer selbst einteilt: sofort wirksam oder erst nach Bestätigung durch die Führung?
   *Empfehlung:* sofort wirksam, in der Einteilungstafel markiert („selbst eingeteilt 09:12“) und jederzeit korrigierbar. Geht nur, wenn das Fahrzeug im laufenden Rahmeneinsatz eingesetzt ist.
7. **Trupps ohne Fahrzeug.** Als eigene Einheit im Rahmeneinsatz, die wie ein Fahrzeug alarmiert wird?
   *Empfehlung:* ja, als Art „Trupp“ in `frame_operation_vehicles` (wie Fremdfahrzeuge), mit Status und Zuweisung an Einsätze.
8. **Besatzung.** Ergibt sich die Besatzung automatisch aus der Einteilung?
   *Empfehlung:* ja, sobald mindestens eine Person eingeteilt ist (Funktion F/UF/H → F/UF/E); sonst bleibt die manuelle Zahl (Fremdfahrzeuge).
9. **Dokumentation der Einteilung.** ETB oder technisches Protokoll?
   *Empfehlung:* technisches Protokoll und Einteilungsliste im Archiv-PDF; im ETB nur die Besatzungsänderung wie heute, sonst wird es unlesbar.
10. **Funktionskonten.** Ortsfeste Geräte (UHS-Tablet, BR-Tablet, Fernseher) als dauerhafte Funktionskonten mit Passkey auf dem Gerät, Entsperren am UHS-Tablet mit Name aus der Einteilung und persönlicher Geräte-PIN?
    *Empfehlung:* ja. Alternative wäre, beim heutigen „Namen tippen“ zu bleiben; dann fehlt die Sicherheit, wer wirklich bedient hat.
11. **Ablösung der QR-Geräte.** Parallel bis Etappe 3, dann per Einstellung aus, später ausbauen?
    *Empfehlung:* ja. Ansichtslinks bleiben unverändert; die Dashboard-Etappe 3 (Anzeigegerät per QR) entfällt zugunsten des Funktionskontos Anzeige.
12. **Benachrichtigungen.** Web Push als Opt-in für Alarmierung des eigenen Fahrzeugs/Trupps, Einteilungswechsel und angekündigte Patienten, Inhalt ohne Stichwort und Adresse?
    *Empfehlung:* ja, als letzte Etappe, mit deutlichem Hinweis „ersetzt keine Alarmierung“. Inhalt nur „Neuer Einsatz für RTW 1/83-1“, weil die Nachricht über Apple/Google läuft.
13. **Was „Mein Dienst“ zeigt.** Einsatz des Fahrzeugs, Kollegen, Notiz, Patientenprotokoll; **keine Lagekarte** und **kein Status setzen** am Handy?
    *Empfehlung:* ja, schlank lassen. Lagekarte (nur Einsatzort) und Status vom Handy später, wenn sich Bedarf zeigt.
14. **UHS-Helfer mit vorläufigem Konto.** Entschieden (Andreas, 06.12.2026): nein, UHS nur mit festem Konto; die Führung übernimmt ein vorläufiges Konto beim Dienst und teilt es dann ein.

## Akzeptanzkriterien (Etappen 1 und 2)

- Eine eingeladene Person setzt über den Link ein Passwort, meldet sich an und sieht „Du bist gerade nicht eingeteilt“, aber keinen Einsatz.
- Ein vorab angelegter Helfer „STMVicoVogelgesang“ ohne Zugang lässt sich einteilen und steht mit Namen am Fahrzeug; registriert sich Vico Vogelgesang aus Steinheim per Registrierungs-QR, ordnet die Führung das Konto mit einer Bestätigung diesem Eintrag zu.
- Eine Person registriert sich per Registrierungs-QR, erscheint bei der Führung als neu registriert und anwesend; die Führung übernimmt sie oder lehnt ab.
- Ein Helfer auf einem Fahrzeug legt mit Passwort-Sitzung ein Patientenprotokoll an und liest nur seine eigenen. Als UHS-Helfer liest dieselbe Person die offenen Protokolle der UHS ohne zweiten Faktor und verliert den Zugriff, sobald ihre Einteilung endet. Als UHS-Leitung wird sie vor dem ersten Protokoll nach dem zweiten Faktor gefragt, kann ihn dort einrichten und arbeitet danach ohne neue Anmeldung weiter; ohne zweiten Faktor bekommt die UHS-Ansicht keine Patientendaten, serverseitig geprüft.
- Ein vorläufiges Konto lässt sich nicht auf eine UHS oder in die Führung einteilen; serverseitig geprüft.
- Die Führung teilt eine Person auf ein Fahrzeug ein; die Person sieht den Einsatz dieses Fahrzeugs, sobald es alarmiert ist, und keinen anderen; die Besatzung zeigt ihren Namen und zählt sie.
- Ein Wechsel der Einteilung entzieht sofort die alten Rechte, auch offene Live-Verbindungen.
- Jede Einteilung steht im technischen Protokoll und in der Einteilungsliste des Archivs.
- Tests für Rechte je Einteilung, Schritt nach oben zum zweiten Faktor, Einladung (Ablauf, einmalig), Registrierungs-QR (Ablauf, Widerruf, Übernahme, Deaktivieren nach 7 Tagen), Besatzung aus der Einteilung und Migration der Mitarbeit.
