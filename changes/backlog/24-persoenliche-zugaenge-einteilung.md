# 24 Persönliche Zugänge und Einteilung

**Status:** entschieden (Andreas, 06.12.2026: alle Fragen). Umsetzung in vier Etappen, beginnend mit Migration 085. Etappe 1 umgesetzt. Etappe 2 in drei Schritten: 2a Einteilung (Migration 086: Einteilungstafel als Reiter „Einteilung“, Trupps, Besatzung aus der Einteilung, Namen an Fahrzeug/UHS/BR, Einteilungsliste im Archiv) umgesetzt, 2b Rechte aus der Einteilung und 2c Rollenmodell ebenso (die Rollen Mitarbeit und Einsatzleiter mobil gibt es seit Migration 092 nicht mehr). Etappe 3 (Funktionskonten UHS-Tablet, BR-Tablet, Anzeige) und Etappe 4 (Web Push) umgesetzt; offen ist nur „Später“.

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
- **Einladung** (`invitation`): Einmallink zum Anlegen des Zugangs (Passwort, wahlweise Passkey), per Mail verschickt oder als Link bzw. QR-Code weitergegeben. Verallgemeinert den Einrichtungslink aus Spez. 02.
- **Registrierungs-QR** (`registration_code`): QR-Code eines Rahmeneinsatzes, mit dem sich Helfer vor Ort selbst ein Konto anlegen und als anwesend melden.
- **Einteilung** (`assignment`): wer in einem Rahmeneinsatz von wann bis wann wo eingesetzt ist (Fahrzeug, Trupp, UHS, Bereitstellungsraum, Führung) und in welcher Funktion (Führer, Unterführer, Helfer). Nur anhängen; ein Wechsel beendet die alte und beginnt eine neue.
- **Anwesend**: eine Person, die sich für den Dienst gemeldet hat, aber noch nicht eingeteilt ist.
- **Trupp** (z. B. **Sanitätstrupp**): eine Einheit ohne Fahrzeug (Fußstreife, Radstreife). Technisch ein **Fahrzeug** mit der Fahrzeugart „Sanitätstrupp“, alarmierbar, mit Status und auf Wunsch mit Traccar-Gerät.
- **Funktionskonto** (`function_account`): Konto ohne Person für ein ortsfestes Gerät, Arten UHS, Bereitstellungsraum, Anzeige.

## Vorschlag

### Rollenmodell

Zwei Ebenen: die **Kontorolle** gilt immer, die **Funktion in der Einteilung** nur in einem Rahmeneinsatz und nur, solange die Einteilung läuft.

**Kontorollen** (am Konto, von Admin vergeben):

| Kontorolle | Für wen | Darf immer | Zweiter Faktor |
|---|---|---|---|
| **Admin** | wenige Verantwortliche | alles der Führung, dazu Nutzer, Einstellungen, Systemprotokoll, Updates | Pflicht |
| **Führung** | feste Führungskräfte (Zug-/Bereitschaftsleitung) | alle Rahmeneinsätze sehen, anlegen, vorbereiten, abschließen; Stammdaten; Helfer anlegen und einladen; überall einteilen; Patientenprotokolle mitlesen | Pflicht |
| **Helfer** | alle anderen Personen | nur „Mein Dienst“; alles Weitere aus der Einteilung | nur wo die Funktion es verlangt |
| **Funktionskonto** | ortsfeste Geräte (UHS-Tablet, BR-Tablet, Anzeige) | nur die Stelle, der es im Rahmeneinsatz zugeteilt ist | UHS-Tablet ja |

Die heutige Rolle **Mitarbeit** geht in Helfer auf, **Einsatzleiter mobil** in Führung bzw. die Funktion Einsatzleitung: Die Mobilansicht `/m` steht jedem offen, der im Rahmeneinsatz die Lage sehen darf, und ist einfach die Handy-Ansicht.

**Funktionen in der Einteilung** (je Rahmeneinsatz):

| Stelle | Funktion | Darf in diesem Rahmeneinsatz | Zweiter Faktor | Stärke |
|---|---|---|---|---|
| Führung | **Einsatzleitung** | wie heute Mitarbeit (ETB, Lagekarte, Einsätze, Status, Stärke), dazu **einteilen**, Registrierungs-QR zeigen, Ansichtslinks, Patientenprotokolle mitlesen | für Mitlesen | F |
| Führung | **Führungsassistenz** (ELW) | wie heute Mitarbeit: ETB, Lagekarte, Einsätze, Status, Stärke | nein (Mitlesen nur mit) | UF oder E |
| Fahrzeug / Trupp | **Fahrzeugführer**, **Helfer** | Mein Dienst mit Einsatz des Fahrzeugs, eigene Patientenprotokolle | nein | UF bzw. E |
| UHS | **UHS-Leitung** | siehe „UHS: Helfer und Leitung“, dazu in die eigene UHS einteilen | ja | UF |
| UHS | **UHS-Helfer** | siehe „UHS: Helfer und Leitung“ | nein | E |
| Bereitstellungsraum | **Raumleitung**, **Helfer** | Raumansicht (Annahme, Abgang) | nein | UF bzw. E |

- Eine Person hat zu einer Zeit **eine** Einteilung je Rahmeneinsatz. Führung und Admin brauchen keine Einteilung, um zu arbeiten; teilt man sie ein, zählen sie zur Stärke und erscheinen an der Stelle.
- Die Stärke-Spalte ist der Vorschlag für die Besatzung; die Funktion lässt sich beim Einteilen auf F, UF oder E umstellen, wenn es im Einzelfall anders ist.

### Wie Helfer zu einem Konto kommen

1. **Einladung vorab** (Admin oder Führung, Seite „Helfer“ in der Datenversorgung): Name, Gliederung, optional E-Mail. „Einladen“ verschickt den Link per Mail (bestehender SMTP-Versand aus PR 134) oder zeigt ihn als Link und QR-Code zum Weitergeben (Messenger, ausgedruckt). Der Link gilt 7 Tage, einmal. Der Helfer setzt damit ein **Passwort** (wahlweise gleich einen Passkey) und ist fertig. 
2. **Registrierung beim Dienst** (Registrierungs-QR): Die Führung zeigt am Rahmeneinsatz „Registrierungs-QR“ (am Bildschirm, ausgedruckt am ELW). Der Helfer scannt, gibt Vor- und Nachname und Gliederung ein, wählt Nutzername und Passwort und ist **anwesend** in diesem Dienst. Die Führung sieht „Neu registriert: Max Muster (STM)“, um es einem vorab angelegten Eintrag zuzuordnen (siehe unten). Wer registriert ist, ist registriert (Andreas, 06.12.2026): Die Kontrolle liegt bei der **Einteilung**, die nur die Führung vornimmt; ohne Einteilung sieht das Konto nichts.
   - Der Code gilt bis zum Ende des Rahmeneinsatzes, optional kürzer, und ist widerrufbar. Ein abgelaufener Code zeigt eine neutrale Meldung.
3. **Wer schon ein Konto hat**, meldet sich mit Passwort oder Passkey an. Passwort vergessen: neuer Einmallink von der Führung (wie heute der Einrichtungslink).

### Nutzername und vorab angelegte Helfer

Festes Namensschema (Andreas, 06.12.2026), damit Helfer **schon vorab eingeteilt** werden können, auch wenn sie noch kein Konto eingerichtet haben:

- **Nutzername = Kürzel der Gliederung + Vorname + Nachname**, ohne Leerzeichen: „STMVicoVogelgesang“ (Vico Vogelgesang, OV Steinheim), „GROStefanKoch“ (Stefan Koch, OV Großbottwar). Gilt für Helfer und Funktionskonten („STMUHSTablet1“), **nicht für Admins**.
- Die **Gliederungen in den Stammdaten bekommen ein Kürzel** (2–4 Großbuchstaben, eindeutig, z. B. STM, GRO, MAN). Ohne Kürzel kann man für eine Gliederung keine Helfer anlegen.
- Der Name wird **vom System gebildet**, nicht getippt: Umlaute und ß werden umgeschrieben (ä → ae, ß → ss), Bindestriche, Leerzeichen und Apostrophe fallen weg, jeder Namensteil beginnt groß („Anna-Lena Müller-Lüdenscheidt“ → „STMAnnaLenaMuellerLuedenscheidt“). Groß- und Kleinschreibung spielt bei der Anmeldung wie heute keine Rolle. Gibt es den Namen schon, hängt eine Ziffer an („STMMaxMuster2“).
- **Angezeigt wird der richtige Name** (Andreas, 06.12.2026), nicht der Nutzername: im ETB, im technischen Protokoll, im Patientenprotokoll, an Fahrzeug, UHS und Einteilungstafel steht „Stefan Koch (GRO)“ bzw. „Vico Vogelgesang (STM)“. Als Urheber wird dieser Anzeigename wie heute als Momentaufnahme gespeichert, damit alte Einträge stimmen, auch wenn sich Name oder Gliederung später ändern. Konten ohne Schema (Admins, bestehende Konten) zeigen ihren hinterlegten Namen, ohne Kürzel, wenn keine Gliederung gesetzt ist.
- Der Nutzername **bleibt**, wenn jemand die Gliederung wechselt oder heiratet; der angezeigte Name und die Gliederung ändern sich, der Nutzername nur auf Wunsch durch einen Admin.
- **Vorab anlegen:** Admin oder Führung legt Helfer mit Vorname, Nachname und Gliederung an (einzeln oder als Liste zum Einfügen). Die Person hat damit einen Eintrag im Zustand **„ohne Zugang“**: Sie lässt sich einteilen und erscheint mit Namen an Fahrzeug, UHS und Bereitstellungsraum, kann sich aber nicht anmelden.
- **Zugang holen:** Die Einladung gilt für genau diesen Eintrag. Wer sich per Registrierungs-QR registriert und dabei denselben Nutzernamen ergibt, wird dem vorab angelegten Eintrag zugeordnet, **sobald die Führung bestätigt**, dass es diese Person ist (sonst könnte sich jeder unter einem fremden Namen in eine fremde Einteilung setzen). Bis dahin ist es ein eigenes Konto ohne Einteilung. Hat der Eintrag schon einen Zugang, heißt es „Dieses Konto gibt es schon, bitte anmelden“.
- **Grundsatz bleibt:** Wer mit der Anwendung arbeitet, braucht einen eigenen Zugang. Vorab eingeteilt sein heißt nur, dass der Name schon auf dem Fahrzeug steht.

### Anmeldung

- **Passwort reicht in der Regel** (Andreas, 06.12.2026). Helfer melden sich mit Nutzername und Passwort an; die bestehenden Regeln gelten (Liste geleakter Passwörter, Kontosperre, bekannte Geräte). Ein **Passkey ist freiwillig** und wird angeboten („Schneller anmelden mit Fingerabdruck“).
- **Zweiter Faktor nur, wo jemand fremde Patientendaten lesen kann** (Andreas, 06.12.2026): Wer in einem Rahmeneinsatz als **Helfer auf einem Fahrzeug oder Trupp** oder als **UHS-Helfer** eingeteilt ist, legt Patientenprotokolle **auch ohne zweiten Faktor** an, weil sein Lesezugriff eng begrenzt ist (Fahrzeug: nur eigene, bis 20 Minuten nach Übergabe oder Abschluss, Spez. 20; UHS-Helfer: siehe „UHS: Helfer und Leitung“). Das ändert Entscheidung 18 aus Spez. 20 für diesen Fall. Für alle anderen Zugriffe auf Patientendaten bleibt sie:
  - **Ohne zweiten Faktor:** Mein Dienst, Einteilung, Bereitstellungsraum, Fahrzeug/Trupp einschließlich eigener Patientenprotokolle, UHS-Helfer, Führung ohne Mitlesen.
  - **Mit zweitem Faktor:** UHS-Leitung, Mitlesen in der Führung, Ablage, Patientenauskunft. Die App fragt beim ersten Zugriff nach dem zweiten Faktor (**Schritt nach oben**, ohne neue Anmeldung). Hat die Person noch keinen, richtet sie ihn dort ein: am einfachsten einen **Passkey** (ein Fingerabdruck, zählt als beide Faktoren), sonst TOTP. Danach gilt die Sitzung als „mit zweitem Faktor“, bis sie endet.
  - Maßgeblich ist die **Einteilung im jeweiligen Rahmeneinsatz**, nicht das Konto: Dieselbe Person kann heute Helfer auf dem RTW sein (Passwort genügt) und morgen UHS-Leitung (zweiter Faktor).
- Sitzung 12 Stunden wie in der Mobilansicht.
- Admin und Führung bleiben wie heute (zweiter Faktor Pflicht). Die Einstellung „2FA für alle“ entfällt (wirkte nach dem Rollenmodell auf keine Rolle mehr).

### Was ein Helfer sieht

Nach der Anmeldung landet ein Helfer auf **„Mein Dienst“** (`/h`), schlank für das Handy:

- **Nicht eingeteilt:** „Du bist gerade nicht eingeteilt.“ Läuft ein Dienst, für den er registriert oder eingeladen ist, steht dort „Ich bin da“; das meldet ihn als anwesend. Kein Einsatz, keine Lage.
- **Auf Fahrzeug oder Trupp:** Funkrufname, Kollegen mit Funktion, der Einsatz, dem das Fahrzeug gerade zugewiesen ist (Nummer, Stichwort, Adresse), groß **„Patient zu Einsatz erfassen“**, klein „Patient ohne Einsatz erfassen“ (wie heute auf dem Helfergerät, Spez. 20), die Notiz des Rahmeneinsatzes (Funkkanäle, Treffpunkt, Spez. 23).
- **Im Bereitstellungsraum:** die Raumansicht (Spez. 19) unter seinem Namen.
- **In der UHS:** Belegungstafel und Protokolle der UHS (Spez. 22), je nach Funktion als UHS-Helfer oder UHS-Leitung (siehe unten).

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
- **In der Führung:** die volle Lageansicht des Rahmeneinsatzes, je nach Funktion (siehe „Rollenmodell“).
- Mehrere Einteilungen gleichzeitig gibt es nicht; wer wechselt, wechselt.

### Einteilung

- **Wer teilt ein:** Admin, Führung und die **Einsatzleitung** des Rahmeneinsatzes, in der Dienstvorbereitung (vorab planen) und im laufenden Dienst (jederzeit umsetzen), für alle Stellen. Helfer teilen sich **nicht selbst** ein; einen Fahrzeug-QR zum Selbst-Einteilen gibt es nicht (Andreas, 06.12.2026). Die UHS-Leitung teilt zusätzlich in ihre eigene UHS ein.
- **Auch ohne Konto:** Vorab angelegte Helfer ohne Zugang lassen sich einteilen wie alle anderen (Andreas, 06.12.2026: „Es können auch Helfer eingeteilt werden, die sich nicht registrieren“). Sie zählen zur Besatzung, sehen aber natürlich nichts.
- **Einteilungstafel** in der Lageansicht (neuer Reiter „Einteilung“ im Hauptfenster, Spez. 18, und in der Vorbereitung): Spalten **Anwesend**, **Führung**, je Fahrzeug bzw. Trupp, je UHS, je Bereitstellungsraum. Personen per Ziehen oder Auswahl umsetzen, Funktion am Namen (F / UF / H).
- **Darstellung an allen Stellen:** Fahrzeugkarte zeigt die Besatzung mit Namen („Muster (UF), Beispiel, Test“), UHS und Bereitstellungsraum zeigen ihr Personal, die Stärke-Summe kennt Eingeteilte und Gemeldete. Mobilansicht und Dashboard zeigen nur Zahlen (Dashboard-Baustein „Einteilung“ später).
- **Besatzung aus der Einteilung:** Sind Personen auf ein Fahrzeug eingeteilt, ergibt sich die Besatzung F/UF/E/G aus ihren Funktionen. Sie **lässt sich von Hand überschreiben** (z. B. zwei Helfer ohne Eintrag fahren mit); die Anzeige sagt dann „von Hand“. Ohne Eingeteilte bleibt die Zahl wie heute von Hand (Fremdfahrzeuge).
- **Protokoll:** Jede Einteilung und jeder Wechsel steht mit Zeit und Urheber im technischen Einsatzprotokoll. Das Archiv-PDF bekommt eine **Einteilungsliste** (wer wann wo). Ins ETB kommt nur die Besatzungsänderung wie heute.
- **Trupp ohne Fahrzeug:** technisch ein **Fahrzeug** mit der Fahrzeugart „Sanitätstrupp“ (Andreas, 06.12.2026). Feste Trupps stehen in den Stammdaten wie Fahrzeuge, mit Funkrufname und **optional Traccar-Gerät** (z. B. ein Handy mit Traccar-App); spontane Trupps legt man im Rahmeneinsatz an wie ein Fremdfahrzeug. Damit ist ein Trupp alarmierbar, hat Status und erscheint in Disposition und Lagekarte, ohne neuen Mechanismus.

### Funktionskonten für ortsfeste Geräte

- Admin legt Funktionskonten einmal an, z. B. „EENord UHS-Tablet 1“, „EENord BR-Tablet“, „ELW-Anzeige“. Eingerichtet wird das Gerät per Einmallink, am besten mit einem Passkey **auf dem Gerät**; ein UHS-Tablet braucht wegen der Patientendaten immer einen zweiten Faktor (Passkey oder Passwort + TOTP). Es bleibt über Dienste hinweg eingerichtet.
- Je Rahmeneinsatz teilt die Führung das Funktionskonto einer Stelle zu (UHS 1, BR Nord) oder als Anzeige. Ohne Zuteilung zeigt es „Nicht zugeteilt“.
- **UHS-Tablet:** PIN-Sperre wie heute. Entsperrt wird mit **Name aus der Liste der in diese UHS eingeteilten Personen und deren persönlicher Tablet-PIN** (vom Helfer im eigenen Konto gesetzt). Damit steht der richtige Name am Eintrag, ohne Tippen und ohne Raten.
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
| Helfergerät (`patient_devices`, `helfer`) | persönliches Konto + Einteilung Fahrzeug/Trupp | entfällt mit Etappe 2 |
| UHS-Gerät (`patient_devices`, `uhs`) | Funktionskonto UHS + persönliche Tablet-PIN | entfällt mit Etappe 3 |
| Raumgerät (`room_devices`) | Helfer mit Einteilung BR oder Funktionskonto BR | entfällt mit Etappe 3 |
| Mitarbeit + Zuweisung (`frame_operation_members`) | Helfer mit Einteilung Führungsassistenz (siehe Rollenmodell) | Migration: Konten werden Helfer, offene Zuweisungen werden Einteilungen |
| Einsatzleiter mobil | Führung bzw. Einsatzleitung auf dem Handy (siehe Rollenmodell) | Migration: Konten werden Führung oder Helfer, Entscheidung je Konto durch Admin |
| Einrichtungslink EL mobil (`passkey_setup_links`) | allgemeiner Einmallink (Einladung, neues Gerät) | gleiche Tabelle, erweitert |
| Ansichtslink (`view_links`) | bleibt | – |
| Dashboard-Etappe 3 (Anzeigegerät per QR) | Funktionskonto Anzeige | entfällt dort |

- **QR-Zugänge werden abgeschafft, ohne Übergangszeit** (Andreas, 06.12.2026: „bisher noch alles Beta … QR abschaffen und fertig“). Jeder QR-Weg fällt mit der Etappe weg, die ihn ersetzt; Code, Seiten und Aktionen gehen, die Tabellen bleiben nur als Urheber-Verweis für vorhandene Einträge.
- Patientenprotokolle nennen als Urheber künftig das Konto: „Max Muster (STM) · RTW 1/83-1“ bzw. „UHS 1 · UHS-Tablet 1 · Max Muster (STM)“. Die Tabellen im Schema `patient`, die heute auf ein Gerät zeigen (z. B. `record_holders`, `record_placements`), bekommen dafür eine Spalte für das Konto; alte Einträge bleiben unverändert.
- Der Pfad `/h` aus Spez. 04 wird der Helferbereich. Die Sonderregel „nur `/h` und `/m` öffentlich“ aus `00-uebersicht.md` trifft heute nicht mehr zu (der Server ist ganz über Caddy erreichbar); jeder Bereich sichert sich selbst ab.

### Datenschutz

- Gespeichert je Person: Vor- und Nachname, Gliederung, optional E-Mail, Passkeys, Tablet-PIN (Hash), Benachrichtigungs-Abos, Einteilungen. Keine Telefonnummer, keine Qualifikation in Etappe 1.
- Einteilungen gehören zur Einsatzdokumentation und bleiben mit dem Rahmeneinsatz erhalten; beim Löschen eines Kontos bleibt der Name als Text (Regel aus Spez. 02).
- Die Datenschutzerklärung bekommt einen Abschnitt zu Helferkonten, Einteilung und Web Push (Empfänger: Push-Dienste der Betriebssysteme).

## Etappen

1. **Konten für Helfer:** Rolle Helfer, Kürzel je Gliederung, Nutzername nach Schema, Helfer vorab anlegen (ohne Zugang), Seite „Helfer“ (anlegen, einladen, zuordnen, deaktivieren) für Admin und Führung, Einladung per Mail oder Einmallink/QR, Registrierungs-QR je Rahmeneinsatz, Anmeldung per Passwort (Passkey freiwillig), „Mein Dienst“ mit „Ich bin da“. Migration **085**. Umgesetzt; Helfer brauchen keinen zweiten Faktor, auch nicht mit Patientenprotokoll, und haben in der vollen Anwendung kein Recht. „Ich bin da“ meldet ein angemeldeter Helfer, indem er den Registrierungs-QR scannt; eine Liste der Dienste sieht er nicht. Den zweiten Faktor als Schritt nach oben bringt Etappe 2 mit dem ersten Zugriff auf Patientendaten.
2. **Einteilung:** zweiter Faktor als Schritt nach oben vor Patientendaten, Namen statt Nutzernamen als Urheber in ETB und Protokollen, Tabelle der Einteilungen, Einteilungstafel in Vorbereitung und Lageansicht, Trupps, Besatzung aus der Einteilung, Namen an Fahrzeug/UHS/BR, „Mein Dienst“ mit Fahrzeug und Patientenprotokoll über das Konto, Rollenmodell umstellen (Mitarbeit und Einsatzleiter mobil gehen auf), Helfergerät-QR entfällt, Einteilungsliste im Archiv. In Teilen: **2a** Einteilung (Migration 086) umgesetzt. **2b-1** (Migration 087) umgesetzt: Wer auf ein Fahrzeug oder einen Trupp eingeteilt ist, erfasst Patienten über das Konto; technisch hängt je Konto und Fahrzeug ein Helfergerät am Konto (`patient_devices.user_id`), das nur gilt, solange die Einteilung besteht, so bleiben die Regeln aus Spez. 20 (nur eigene, 20 Minuten nach Übergabe) unverändert. Der Helfergerät-QR ist weg, noch angemeldete Helfergeräte hat die Migration abgemeldet. Urheber ist „Vico Vogelgesang (STM) · RTW 1/83-1“. **2b-2** (Migration 088) umgesetzt: In eine UHS Eingeteilte arbeiten über das Konto, mit einem UHS-Gerät dieser UHS am Konto (ohne Sperre); UHS-Helfer lesen Abgeschlossenes oder Übergebenes nur noch 20 Minuten und pflegen keine Bereiche, die UHS-Leitung braucht den Schritt nach oben unter „Mein Dienst“ (Passkey des Kontos oder Code der Authenticator-App; die Sitzung wird durch eine mit zweitem Faktor ersetzt). **2c-1** (ohne Migration) umgesetzt: Wer in die Führung eines Rahmeneinsatzes eingeteilt ist, arbeitet mit seinem Konto in diesem Rahmeneinsatz in der vollen Anwendung, solange die Einteilung offen ist: Führungsassistenz wie Mitarbeit, Einsatzleitung dazu Einteilung, Registrierungs-QR und Ansichtslinks (neues Recht „einsatz-leiten“); Mitlesen nach dem Schritt nach oben, wie Mitarbeit ohne Name und Anschrift bei Erhöhter Vertraulichkeit. Rahmeneinsatz abschließen, Fahrzeuge einsetzen und Traccar bleiben bei Admin und Führung. Helfer beginnen weiter bei „Mein Dienst“, dort führt „Lage öffnen“ in die Lageansicht. **2c-2a** (ohne Migration) umgesetzt: `/m` steht allen offen, die die Lage eines Rahmeneinsatzes sehen dürfen (Einsatzleiter mobil alle, Admin und Führung alle, Mitarbeit zugewiesene, Führung aus der Einteilung ihren); „Mein Dienst“ verlinkt sie als „Lageüberblick fürs Handy“. **2c-2b** (ohne Migration) umgesetzt: Neue Konten unter „Nutzer“ sind nur noch Admin oder Führung; Konten mit Mitarbeit oder Einsatzleiter mobil wandelt der Admin mit „In Helfer umwandeln“ um (Vorname, Nachname, Gliederung; Nutzername, Passwort und Passkeys bleiben, Sitzungen enden), offene Zuweisungen werden zur Einteilung als Führungsassistenz. Feste Führungskräfte stellt er auf Führung. Die beiden Rollen verschwinden ganz (Code und Datenbank), sobald kein Konto sie mehr hat. **2c-3** (ohne Migration) umgesetzt: Als Urheber steht der Anzeigename („Stefan Koch (STM)“) in ETB, technischem Protokoll, Stärkemeldungen und Lesezugriffs-Protokoll, als Momentaufnahme; Konten ohne hinterlegten Namen bleiben bei ihrem Nutzernamen. Das Systemprotokoll und die Verwaltung nennen weiter den Nutzernamen.
3. **Funktionskonten:** UHS-Tablet, BR-Tablet, Anzeige; Tablet-PIN je Person; UHS- und Raumgerät-QR entfallen. In Teilen: **3a** (Migration 089) umgesetzt: Rolle Funktionskonto mit Art (heute nur **Anzeige**), angelegt unter „Nutzer“, nur per Passkey über einen Einrichtungslink, den das Gerät selbst öffnet. Je Rahmeneinsatz teilt zu, wer einteilen darf (Reiter „Einteilung“, Karte „Anzeigen“); ein Gerät, das noch anderswo zugeteilt ist, wechselt hierher. Die Anzeige landet auf `/geraet`, wartet dort ohne Zuteilung („nicht zugeteilt“, schaut alle 30 Sekunden nach) und zeigt mit Zuteilung das Dashboard des Rahmeneinsatzes, nur lesend (neues Recht „lage-ansehen“: Dashboard, Live-Strom, Kartenkacheln). Endet die Zuteilung oder der Rahmeneinsatz, geht sie spätestens nach 30 Sekunden zurück auf `/geraet`. Dass sie anzeigt, zählt als Nutzung und hält ihre Anmeldung am Leben. **3b** (Migration 090) umgesetzt: Art **UHS-Tablet**. Die Karte heißt jetzt „Geräte“; ein UHS-Tablet wird dort einer UHS des Rahmeneinsatzes zugeteilt. Jede Person mit eigenem Konto setzt unter „Konto“ ihre **Tablet-PIN** (4–8 Ziffern; „Tablet-PIN“, damit sie nicht mit der PIN des eigenen Handys für den Passkey verwechselt wird). Das Tablet braucht eine Sitzung mit zweitem Faktor, startet gesperrt und zeigt die in seine UHS eingeteilten Personen zur Auswahl; entsperrt wird mit Name und deren Tablet-PIN, gesperrt wie bisher nach 5 Minuten ohne Bedienung. Wer bedient, bestimmt die Rechte (UHS-Leitung oder UHS-Helfer) und steht an jedem Eintrag; endet ihre Einteilung, sperrt das Tablet. Nach 5 falschen PINs endet die Zuteilung des Tablets (steht im technischen Protokoll). Ohne Zuteilung wartet es auf `/geraet`, mit Zuteilung landet es auf `/patienten`. Den bisherigen UHS-QR löst **3d** ab. **3c** (ohne Migration) umgesetzt: Art **BR-Tablet**, unter „Geräte“ einem Bereitstellungsraum zugeteilt (bei nur einem vorgewählt). Es zeigt auf `/raum` die Raumansicht wie ein Raumgerät, aber ohne Code; Einträge stehen unter „BR Nord · BR-Tablet-1“. Ohne PIN-Sperre und ohne zweiten Faktor, wie das bisherige Raumgerät: Im Bereitstellungsraum gibt es keine Patientendaten. Den Raumgerät-QR löst **3d** ab. **3d** (ohne Migration) umgesetzt: UHS- und Raumgerät-QR entfallen, ohne Übergang. Weg sind die QR-Codes und Gerätelisten unter „Patientenprotokolle“ und am Bereitstellungsraum (Stärke), die Anmeldeseiten `/patienten/anmelden/…` und `/raum/anmelden/…` und die Cookies `einsatz_patienten` und `einsatz_raum`. Ein Gerät, das noch per QR angemeldet ist, sieht danach „Kein Zugang“. Unter „Patientenprotokolle“ steht für die Führung stattdessen, wie Geräte zugreifen (eigenes Konto mit Einteilung, UHS-Tablet unter „Einteilung“). Die Tabellen `patient_devices` und `room_devices` bleiben: `patient_devices` hält die Geräte an Konten und UHS-Tablets, beide halten die Urheber vorhandener Einträge.
4. **Benachrichtigungen:** Web Push, PWA-Hinweis. Umgesetzt (Migration **091**): Karte „Benachrichtigungen“ unter „Mein Dienst“ mit „Benachrichtigungen erlauben“ (fragt den Browser und schickt gleich einen Test), danach „Test senden“ und „Ausschalten“; der Hinweis „Ersetzt keine Alarmierung. Zustellung nicht garantiert.“ steht immer dabei. Abmelden schaltet sie auf dem Gerät aus (die Anmeldeseite meldet alle Service Worker ab). Anlässe und Texte: „Neuer Einsatz für RTW 1/83-1“ / „Einsatz 3 · mehr unter „Mein Dienst““ an alle auf dem Fahrzeug Eingeteilten, sobald es einem Einsatz zugewiesen wird (auf jedem Weg: Zuweisen, Einsatz mit Fahrzeug anlegen, Abgang aus dem Bereitstellungsraum); „Neue Einteilung“ bzw. „Einteilung beendet“ mit Stelle und Funktion an die Person; „Patient angekündigt für UHS 1“ / „RTW 1/83-1 · in etwa 10 min“ an alle in die UHS Eingeteilten. Ein Tipp öffnet „Mein Dienst“. Technik: Die Benachrichtigung entsteht in derselben Transaktion wie ihr Anlass (Tabelle `push_outbox`), ein Zusteller im Server schickt sie alle 2 Sekunden über die Bibliothek `web-push` ab, mit Wiederholung bei Fehlern; 404/410 entfernt das Gerät. Alarmierung und Ankündigung gehen mit hoher Dringlichkeit und verfallen nach 30 Minuten, Einteilungen nach 6 Stunden. Der Server schickt nur an die bekannten Push-Dienste (Google, Mozilla, Apple, Microsoft), nie an eine beliebige Adresse. Abweichend vom Plan liegt das VAPID-Schlüsselpaar nicht unter den Dienst-Schlüsseln, sondern wird beim ersten Bedarf erzeugt (Tabelle `push_keys`, privater Schlüssel mit AUTH_ENCRYPTION_KEY verschlüsselt): Es gibt nichts einzurichten, und ein geändertes Paar würde alle Geräte ungültig machen. Eigenes Manifest „Einsatz Helfer“ (`/h/manifest.webmanifest`, Start `/h`) mit PNG-Symbolen; ohne Home-Bildschirm zeigt die Karte den Hinweis, am iPhone in Safari erklärt sie, dass Benachrichtigungen erst von dort gehen. Auf Wunsch (Andreas, 07.12.2026) erreichen auch Admin und Führung „Mein Dienst“ (Link unter „Konto“ und in der Lageführung): ihre eigene Einteilung und Benachrichtigungen, ohne Patienten erfassen; Mitarbeit nicht.
5. **Aufräumen** (Migration **092**, umgesetzt): Die Rollen Mitarbeit und Einsatzleiter mobil gibt es nicht mehr. Verbliebene Konten deaktiviert die Migration (mit Eintrag im Systemprotokoll) und beendet ihre Sitzungen; sie lassen sich in Helfer umwandeln, auf Admin oder Führung stellen oder löschen, aber nicht mit der alten Rolle reaktivieren. Die Zuweisungen (`frame_operation_members`) und der Dialog „Mitarbeit“ in der Lageansicht entfallen; Rechte im Rahmeneinsatz kommen allein aus der Einteilung. Einrichtungslinks gibt es nur noch für Funktionskonten. Nutzer- und Helferverwaltung verweisen aufeinander.

Später: **Helferkarte** (Andreas, 06.12.2026): eine Kartenebene für Helfer mit eigenem Standort, Einsatzort und dem, was die Führung freigibt (z. B. Verpflegungsstationen). Import aus HiOrg-Server, Qualifikationen (SanH, RS, NotSan, Gruppenführer) als Hilfe bei der Einteilung, Helferstunden aus den Einteilungen, Status vom Handy.

## Entscheidungen (06.12.2026)

1. **Rollenmodell** wie im Abschnitt „Rollenmodell“: Kontorollen Admin, Führung, Helfer, Funktionskonto; **Mitarbeit** geht in Helfer + Einteilung auf; **Einsatzleiter mobil** entfällt, `/m` ist die Handy-Ansicht für alle, die die Lage sehen dürfen; in der Führung die Funktionen **Einsatzleitung** und **Führungsassistenz**; die Kontorolle Führung bleibt für feste Führungskräfte, wer nur in einem Dienst führt, ist Helfer mit Einteilung Einsatzleitung.
2. **Wege zum Konto:** Einladung (Mail oder Einmallink/QR) **und** Registrierungs-QR beim Dienst.
3. **Registrierung:** Wer sich per QR registriert, ist registriert; es gibt kein vorläufiges Konto. Die Kontrolle liegt bei der Einteilung („er muss ja so oder so eingeteilt werden“).
4. **Anmeldung:** Passkey keine Pflicht, Passwort reicht in der Regel. Helfer auf Fahrzeug oder Trupp und UHS-Helfer legen Patientenprotokolle auch ohne zweiten Faktor an, weil ihr Lesezugriff begrenzt ist und mit der Einteilung endet. UHS-Leitung, Mitlesen, Ablage und Auskunft verlangen ihn weiter (Schritt nach oben).
5. **Einteilen:** Admin, Führung und Einsatzleitung, in der Vorbereitung oder laufend.
6. **Kein Selbst-Einteilen**, kein Fahrzeug-QR: Einteilung nur über die Führung.
7. **Trupps** sind technisch ein Fahrzeug („Sanitätstrupp“) und können ein Traccar-Gerät haben.
8. **Besatzung** ergibt sich aus der Einteilung und lässt sich von Hand überschreiben. Auch Helfer ohne Registrierung lassen sich einteilen.
9. **Dokumentation:** technisches Protokoll und Einteilungsliste im Archiv-PDF; im ETB nur die Besatzungsänderung.
10. **Funktionskonten** für ortsfeste Geräte, Entsperren am UHS-Tablet mit Name und persönlicher Tablet-PIN.
11. **QR-Zugänge abschaffen**, ohne Übergang (alles noch Beta). Ansichtslinks bleiben; Dashboard-QR entfällt.
12. **Web Push** als Opt-in, letzte Etappe, Inhalt ohne Stichwort und Adresse, Hinweis „ersetzt keine Alarmierung“.
13. **Mein Dienst** schlank, ohne Karte und Status. Später eine **Helferkarte** (eigener Standort, Einsatzort, Freigegebenes wie Verpflegungsstationen).
14. **UHS:** UHS-Helfer und UHS-Leitung wie im Abschnitt beschrieben. (Die frühere Fassung „UHS nur mit festem Konto“ ist mit Entscheidung 3 hinfällig: Wer in die UHS darf, entscheidet die Einteilung durch die Führung.)
15. **Namensschema** Gliederungskürzel + Vorname + Nachname für Helfer und Funktionskonten, nicht für Admins; im ETB steht der Anzeigename „Stefan Koch (GRO)“.

## Akzeptanzkriterien (Etappen 1 und 2)

- Eine eingeladene Person setzt über den Link ein Passwort, meldet sich an und sieht „Du bist gerade nicht eingeteilt“, aber keinen Einsatz.
- Ein vorab angelegter Helfer „STMVicoVogelgesang“ ohne Zugang lässt sich einteilen und steht mit Namen am Fahrzeug; registriert sich Vico Vogelgesang aus Steinheim per Registrierungs-QR, ordnet die Führung das Konto mit einer Bestätigung diesem Eintrag zu.
- Eine Person registriert sich per Registrierungs-QR, erscheint bei der Führung als neu registriert und anwesend und sieht nichts, bis die Führung sie einteilt.
- Ein Helfer auf einem Fahrzeug legt mit Passwort-Sitzung ein Patientenprotokoll an und liest nur seine eigenen. Als UHS-Helfer liest dieselbe Person die offenen Protokolle der UHS ohne zweiten Faktor und verliert den Zugriff, sobald ihre Einteilung endet. Als UHS-Leitung wird sie vor dem ersten Protokoll nach dem zweiten Faktor gefragt, kann ihn dort einrichten und arbeitet danach ohne neue Anmeldung weiter; ohne zweiten Faktor bekommt die UHS-Ansicht keine Patientendaten, serverseitig geprüft.
- Nur Admin, Führung und Einsatzleitung (und die UHS-Leitung für ihre UHS) können einteilen; serverseitig geprüft.
- Die Führung teilt eine Person auf ein Fahrzeug ein; die Person sieht den Einsatz dieses Fahrzeugs, sobald es alarmiert ist, und keinen anderen; die Besatzung zeigt ihren Namen und zählt sie.
- Ein Wechsel der Einteilung entzieht sofort die alten Rechte, auch offene Live-Verbindungen.
- Jede Einteilung steht im technischen Protokoll und in der Einteilungsliste des Archivs.
- Tests für Rechte je Einteilung, Schritt nach oben zum zweiten Faktor, Einladung (Ablauf, einmalig), Registrierungs-QR (Ablauf, Widerruf, Zuordnung zu vorab angelegten Helfern), Besatzung aus der Einteilung und Migration der Mitarbeit.
