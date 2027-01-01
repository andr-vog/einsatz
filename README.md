# Einsatz (DRK-Fork)

Einsatzführungssoftware für Sanitäts- und Betreuungseinsätze im DRK: Lagekarte,
Einsatztagebuch (ETB), Stärkemeldungen und Fahrzeugortung über Traccar.

Dieses Repository ist ein Fork von
[jorgenschaefer/einsatz](https://github.com/jorgenschaefer/einsatz). Er wird für
die Einsatzeinheit Nord des DRK-Kreisverbands Ludwigsburg (Leistungsmodul
Führung) weiterentwickelt, als offene Alternative zu bestehender
Einsatzsoftware. Der Einsatz in anderen Gliederungen ist ausdrücklich möglich.
Die Software befindet sich in Entwicklung und ist noch nicht für den
Produktivbetrieb freigegeben.

Oberfläche und Fachsprache sind deutsch. Die Begriffe sind in
[UBIQUITOUS_LANGUAGE.md](UBIQUITOUS_LANGUAGE.md) festgelegt.

![Lagekarte mit Einsätzen neben dem Einsatztagebuch, nur taktische Einträge](docs/screenshots/lagekarte-etb.png)

<p>
  <img src="docs/screenshots/staerke.png" width="68%" alt="Stärkemeldungen je Station mit Summen">
  <img src="docs/screenshots/mobil.png" width="29%" alt="Lagekarte auf dem Smartphone">
</p>

## Funktionen

- **Rahmeneinsätze** mit eigener Lagekarte und eigenem ETB (früher „Einsätze“,
  Route `/rahmeneinsaetze`). Rahmeneinsätze lassen sich nicht löschen, auch nicht in der Datenbank; versehentlich angelegte werden leer
  abgeschlossen.
- **Einzeleinsatz**: Ein einzelner Einsatz lässt sich über „Einsatz anlegen“
  (auch auf der Startseite) ohne Rahmeneinsatz anlegen und führen, mit einem
  ETB, und bei Bedarf zum Rahmeneinsatz erweitern.
- **Dienstvorbereitung**: Ein Dienst lässt sich vorab mit geplantem Beginn
  vorbereiten (Lagekarte, Abschnitte, Fahrzeuge, Ansichtslinks), ohne dass ein
  ETB läuft; bis „Dienst eröffnen“ geht alles ins technische Protokoll. Eine
  Vorbereitung, die nicht stattfindet, wird „nicht durchgeführt“.
- **Lagekarte** auf OpenStreetMap mit taktischen Zeichen nach DV 102,
  gezeichneten Flächen (Polygone, Linien, Kreise), KML-Ebenen und Lageplänen
  als PDF oder PNG.
- **Einsatztagebuch (ETB)** für die fachliche Dokumentation: nummerierte
  Einträge mit Zeitstempel; Korrekturen und Streichungen bleiben
  durchgestrichen sichtbar.
- **Technisches Einsatzprotokoll**, getrennt vom ETB und nur lesbar: technische
  Ereignisse wie Tracker-Zuordnungen, „veraltet“/„wieder live“, die
  Einteilung von Helfern und Ereignisse eingesetzter Fahrzeuge.
- **Stärkemeldungen** je Station mit Summen und Verlauf, geschrieben als
  F/UF/E/G („0/1/3/4“, in der Oberfläche mit unterstrichener Gesamtstärke).
- **Fahrzeug- und Kräfteübersicht**: Führung und Admin setzen Fahrzeuge der
  Stammdaten in einen Rahmeneinsatz ein und lösen sie wieder heraus. Je Fahrzeug
  FMS-Status per Klick (1–4, 6–8), Sprechwunsch (5, 0) als quittierbarer
  Hinweis und Besatzung; das darf auch die Führungsassistenz. Summen je Status
  stehen getrennt neben denen der Stärkemeldungen. Jede Änderung steht im ETB
  und im technischen Einsatzprotokoll. Ein Fahrzeug lässt sich mit einem
  Kartenzeichen verknüpfen, das dann seinen Status zeigt.
- **Einsätze** unter dem Rahmeneinsatz (z. B. ein verletzter Läufer):
  laufende Nummer („E 3“), Bezeichnung, Stichwort, Ort, Melder und
  Meldezeitpunkt, optional eine Einsatzstelle auf der Lagekarte, ein eigenes
  ETB. Fahrzeuge aus dem Pool werden zugewiesen (auch direkt aus einem
  anderen Einsatz) und kehren mit dem Abschluss in den Pool zurück. Ihr
  Status steht dann im ETB des Einsatzes, Zuweisungen nur im technischen
  Protokoll; das ETB des Rahmeneinsatzes erhält nur Eröffnung und Abschluss.
  Ansichtslinks zeigen eine Einsatzstelle nur als „E 3“.
- **Abschnitte** als optionale Gruppierung der Einsätze (z. B. ein
  Streckenabschnitt): Name eindeutig je Rahmeneinsatz, nicht löschbar.
  Einsätze werden beim Anlegen oder danach einem Abschnitt zugeordnet; die
  Einsatzliste lässt sich danach gruppieren und filtern („Ohne Abschnitt“
  für den Rest), die Fahrzeugübersicht zeigt „E 3 · Nord“. Anlegen,
  Umbenennen und Zuordnen stehen im technischen Protokoll.
- **Live-Punkt** am Funkrufnamen jedes Kartenzeichens: grün bei einer
  Traccar-Position jünger als 3 Minuten, rot bei einer veralteten, grau ohne
  Tracker; auch auf der Karte der Ansichtslinks.
- **Fahrzeugortung ausschließlich über einen eigenen
  [Traccar](https://www.traccar.org/)-Server**: Ein Kartenzeichen folgt einem
  Traccar-Gerät; Smartphones melden bei Bedarf über die Traccar-Client-App.
- **Fahrzeugspuren**: Die App hält den Weg jedes Kartenzeichens mit Tracker
  selbst fest (ein Punkt je 25 m oder 5 Minuten), zeigt ihn auf Wunsch auf der
  Lagekarte, nimmt ihn als Skizze in Archiv und Zwischenstand auf und bietet
  ihn Führung und Admin als GPX an.
- **Rollen und Einteilung**: Admin (Nutzerverwaltung, Systemprotokoll und
  alles Übrige), Führung (alle Rahmeneinsätze, Stammdaten), Helfer (persönliches
  Konto, Start bei „Mein Dienst“ unter `/h`) und Funktionskonto (ortsfestes
  Gerät wie Anzeige, UHS- oder BR-Tablet, nur per Passkey). Was ein Helfer in
  einem Rahmeneinsatz darf, ergibt seine Einteilung: Einsatzleitung und
  Führungsassistenz arbeiten in der Lage mit (ETB, Stärke, Lagekarte,
  Fahrzeugstatus), die Einsatzleitung teilt dazu ein; Fahrzeug, UHS und
  Bereitstellungsraum geben die Rechte dort. Die Mobilansicht unter `/m` sehen
  Admin, Führung und die Führung aus der Einteilung. Jede Server Action, Seite
  und Route prüft Rolle und Einteilung. Die früheren Rollen Mitarbeit und
  Einsatzleiter mobil gibt es nicht mehr; solche Konten bleiben deaktiviert,
  bis sie in Helfer umgewandelt sind.
- **Stammdaten** für Admins und Führung: Fahrzeuge mit Funkrufname, Typ,
  Gliederung, Regelbesatzung, optionalem taktischem Zeichen und
  Standard-Traccar-Gerät sowie Gliederungen (Ortsverein, Bereitschaft, SEG).
  Stammdaten werden nie gelöscht, nur deaktiviert; jede Änderung landet im
  Systemprotokoll.
- **Zwei-Faktor-Anmeldung** mit einer Authenticator-App (TOTP) und zehn
  Wiederherstellungscodes, Pflicht für Admin und Führung. Helfer brauchen sie
  erst für das, was sie verlangt (etwa Patientenprotokolle lesen).
  Passkeys gibt es für alle Konten. Admins können die Zwei-Faktor-Anmeldung
  zurücksetzen. Nach 10 Fehlversuchen in
  15 Minuten ist die Passwort-Anmeldung eines Kontos 15 Minuten gesperrt;
  Admins können die Sperre vorzeitig aufheben.
- **Systemprotokoll** für Admins: Anmeldungen mit gekürzter IP-Adresse,
  Änderungen an Nutzerkonten und an den Stammdaten. Anmeldeeinträge löscht ein
  täglicher Aufräumlauf im Server nach 90 Tagen; alle anderen Einträge bleiben
  dauerhaft. Die Frist steht an einer Stelle, in der Datenbankfunktion
  `system_log_login_retention()` (Migration `030_system_log_retention.sql`);
  über sie verweigert die Datenbank auch jedes andere Löschen.
- **Einsatzabschluss mit Archiv**: Der Abschluss eines Rahmeneinsatzes ist
  endgültig. Danach nimmt der Server keine Änderung mehr an, und das ETB samt
  den ETBs seiner Einsätze und dem technischen Protokoll wird als PDF/A-2b in
  der Datenbank archiviert, mit SHA-256-Prüfsumme im technischen Protokoll.
  Einzige Ausnahme: ETB-Einträge, die vor dem Abschluss offline erfasst
  wurden, nimmt er bis 24 Stunden danach noch an („nach Abschluss
  nachgetragen“); das Archiv bekommt dann sofort eine weitere Fassung, die
  früheren bleiben. Nachsenden geht aus jeder Lageansicht und aus „Mein
  Dienst“. Das Archiv lässt sich in der Übersicht und im Menü der Lageansicht
  herunterladen, aber weder ändern noch löschen.
- **Archiv per E-Mail**: Ist ein SMTP-Zugang eingerichtet, fragt der Abschluss
  gleich, an wen das Archiv-PDF gehen soll (keine Vorbelegung, frühere
  Empfänger als Vorschläge); später geht es aus dem Menü der Übersicht
  und der Lageansicht erneut. Ein Archiv, dem ein Nachtrag fehlt, geht erst
  nach „Archiv erzeugen“ hinaus. Jeder Versand, auch ein gescheiterter, steht im
  technischen Protokoll. Patientenprotokolle gehen nie per E-Mail.
- **Passwort vergessen**: Mit SMTP-Zugang und fester Adresse der Anwendung
  (`WEBAUTHN_RP_ID`/`WEBAUTHN_ORIGINS`) bietet die Anmeldung „Passwort
  vergessen?“. Helfer, Führung und Admin mit hinterlegter E-Mail-Adresse
  bekommen einen Rücksetzlink (60 Minuten, einmal); ein Konto mit zweitem
  Faktor bestätigt ihn mit Code oder Passkey. Die Antwort verrät nicht, ob es
  ein Konto gibt. Nach jeder Passwortänderung und beim Wechsel der Adresse
  geht ein Hinweis an die Person.
- **Ansichtslinks**, um die Lagekarte ohne Konto zu teilen.
- **Live-Aktualisierung** für alle Betrachter über Server-Sent Events.

## Geplant

Spezifikationen liegen unter [changes/backlog/](changes/backlog/). Als Nächstes
stehen an:

- Fahrzeuge im Einsatz mit automatischer Übernahme des Traccar-Geräts aus den
  Stammdaten.

## Technik

Next.js (App Router), React, TypeScript, Mantine, Leaflet, PostgreSQL.
Getestet mit Vitest und Testing Library, Lint und Formatierung mit Biome.

## Erste Schritte

Voraussetzungen: Node.js (Version in [.nvmrc](.nvmrc)) und Docker für
PostgreSQL.

```sh
npm install
cp .env.example .env          # danach ADMIN_PASSWORD setzen
docker compose up -d          # PostgreSQL auf localhost:5436
npm run db:migrate            # Schema anlegen oder aktualisieren
npm run db:seed               # ersten Admin anlegen
npm run dev                   # http://localhost:3000
```

Anmeldung mit `ADMIN_USERNAME` und `ADMIN_PASSWORD` aus der `.env`. Weil für
Admins ein zweiter Faktor Pflicht ist, führt die erste Anmeldung durch die
Einrichtung einer Authenticator-App.

## Konfiguration

| Variable           | Zweck |
| ------------------ | ----- |
| `DATABASE_URL`     | Verbindungs-URL zu PostgreSQL. Liegt die Datenbank nicht auf derselben Maschine, mit `?sslmode=verify-full&sslrootcert=/etc/einsatz/db-ca/ca.crt` (CA-Datei `ca.crt` in `DATABASE_CA_DIR`, siehe dort; `sslmode=no-verify` verschlüsselt ohne Prüfung): Ohne `sslmode` spricht `pg` Klartext, und jeder Container im selben Docker-Netz könnte mitlesen. In Produktion warnt der Start dann, die Migration ebenso für `MIGRATION_DATABASE_URL`. |
| `MIGRATION_DATABASE_URL` | Optional. Migration und Backup als Eigentümer des Schemas; die App nutzt dann `DATABASE_URL` mit einer eigenen Laufzeit-Rolle ohne Rechte am Schema. Der Server selbst braucht diese URL nicht: `compose.prod.yaml` gibt sie nur den Diensten `migrate` und `backup` (siehe „Betrieb“). Steht sie doch in der Umgebung des Servers, warnt der Start in Produktion. |
| `PATIENT_DATABASE_URL` | Optional. Rolle des Patientenprotokolls (Spezifikation 20) auf derselben Datenbank; nur sie kommt an das Schema `patient`, die Laufzeit-Rolle nicht. Ohne sie ist das Patientenprotokoll aus. Braucht `MIGRATION_DATABASE_URL` und drei verschiedene Rollen; in Produktion ist dann TLS zur Datenbank Pflicht, sonst startet die App nicht. Beim Start fragt die App außerdem die Datenbank, ob ihre beiden Rollen wirklich getrennt sind: Ist eine Superuser oder Eigentümer (auch über eine Mitgliedschaft), oder kommt die Laufzeit-Rolle an das Schema `patient`, startet sie nicht. Mit ihr ist der zweite Faktor bei der Anmeldung für alle Rollen außer Helfern Pflicht. Helfer, die auf einem Fahrzeug, in einem Trupp oder als UHS-Helfer eingeteilt sind, legen Protokolle auch ohne an; für alles Weitere (UHS-Leitung, Mitlesen in der Führung, Ablage) fragt die App nach dem zweiten Faktor, ohne neue Anmeldung (Spezifikation 24). |
| `ADMIN_USERNAME`   | Benutzername des ersten Admins, angelegt von `npm run db:seed` (in `compose.prod.yaml` vom Dienst `migrate`). Nur nötig, solange es keine Benutzer gibt. |
| `ADMIN_PASSWORD`   | Passwort des ersten Admins. Nur nötig, solange es keine Benutzer gibt. Passwortregeln siehe unten. |
| `UPLOADS_DIR`      | Optional. Ablage für hochgeladene Bilder; Standard ist `data/uploads` im Arbeitsverzeichnis. |
| `BACKUP_DIR`       | Optional. Ablage der Sicherungen von `npm run backup`; Standard `data/backups`, im Container `/data/backups`. |
| `BACKUP_KEEP`      | Optional. Wie viele Sicherungen `npm run backup` behält, Standard 14. |
| `DATABASE_CA_DIR`  | Optional, nur `compose.prod.yaml`. Verzeichnis auf dem Host mit dem CA-Zertifikat `ca.crt` der Datenbank, im Container schreibgeschützt unter `/etc/einsatz/db-ca`; Standard `./db-ca`. In den Datenbank-URLs dann `sslmode=verify-full&sslrootcert=/etc/einsatz/db-ca/ca.crt`. Die Sicherung reicht Modus und Zertifikat an `pg_dump` und `pg_restore` weiter. |
| `PATIENT_KEY_DIR`  | Optional. Ablage der Schlüssel der Patientenprotokolle; Standard `data/patient-keys`, im Container `/data/patient-keys` (eigenes Volume). Muss beschreibbar sein, wenn `PATIENT_DATABASE_URL` gesetzt ist. |
| `PROXY_SECRET`     | Geheimnis, das der Reverse-Proxy im Header `X-Einsatz-Proxy` mitschickt; nur solchen Anfragen glaubt die App `X-Forwarded-For` (siehe „Reverse-Proxy: Client-IP“). In Produktion warnt der Start ohne. |
| `TRACCAR_URL`      | Optional. Basis-URL eines Traccar-Servers, z. B. `https://traccar.example.org`, ohne Zugangsdaten oder Query. Ohne sie sind die Traccar-Funktionen ausgeblendet. `http://` nimmt die App in Produktion nur mit `TRACCAR_ALLOW_HTTP=true` an, gedacht für ein abgeschottetes internes Netz; sonst bleibt Traccar aus und Admins sehen den Grund. Traccar nimmt den Token für die Sitzung nur als Query-Parameter an (`/api/session?token=…`), er steht damit in Traccars Zugriffslog. Mit `TRACCAR_USER` und `TRACCAR_PASSWORD` geht die Anmeldung im POST-Body, nicht in der URL. |
| `TRACCAR_ALLOW_HTTP` | Optional. `true` erlaubt `http://` für `TRACCAR_URL` in Produktion. |
| `TRACCAR_TOKEN`    | Traccar-Zugriffstoken. Nötig mit `TRACCAR_URL`, außer `TRACCAR_USER` und `TRACCAR_PASSWORD` sind gesetzt. |
| `TRACCAR_USER`, `TRACCAR_PASSWORD` | Traccar-Anmeldung statt `TRACCAR_TOKEN`. |
| `AUTH_ENCRYPTION_KEY` | Schlüssel, mit dem die TOTP-Geheimnisse verschlüsselt und die Wiederherstellungscodes als HMAC in der Datenbank liegen: 32 Byte in Base64, erzeugen mit `openssl rand -base64 32`. In Produktion Pflicht, sonst startet die App nicht; in der Entwicklung gilt ohne ihn ein fester Entwicklungsschlüssel. |
| `TOTP_ISSUER`      | Optional. Name des Eintrags in der Authenticator-App, Standard `Einsatz (DRK)`; als Konto erscheint der Benutzername. |
| `WEBAUTHN_RP_ID`   | Optional. Domain, an die Passkeys gebunden sind, ohne Schema und Port, z. B. `einsatz.example.org`. Ohne sie sind Passkeys in Produktion aus; in der Entwicklung gilt `localhost`. Ändert sich die Domain, gelten bisherige Passkeys nicht mehr. |
| `WEBAUTHN_ORIGINS` | Optional. Adressen, unter denen die App erreichbar ist, kommagetrennt (etwa Tunnel und Gateway), alle unter `WEBAUTHN_RP_ID`, in Produktion nur `https`. Standard `https://<WEBAUTHN_RP_ID>`. Die erste Adresse steht in den Links der E-Mails („Passwort vergessen“). |
| `W3W_API_KEY`      | Optional. Eigener What3Words-API-Schlüssel der Einheit. Ohne ihn funktioniert alles außer What3Words. |
| `SMTP_HOST`        | Optional. Mailserver für den Versand des Archivs, der Einladungen und der Rücksetzlinks, nur der Name (z. B. `smtp.example.org`). Ohne SMTP-Angaben fehlt der Versand, alles andere geht; eine halbe Konfiguration hält den Server nicht an, das Log und die Übersicht (für Admins) sagen, was fehlt. |
| `SMTP_PORT`        | Optional, Standard `587` mit STARTTLS (Pflicht: ohne TLS verschickt die App nichts). `465` und `2465` heißen TLS von Anfang an, jeder andere Port STARTTLS. Hetzner Cloud sperrt ausgehend 25 und 465, dort also 587 oder die Ausweichports des Anbieters (Scaleway TEM: `2465` mit TLS, `2587` mit STARTTLS). |
| `SMTP_USER`, `SMTP_PASSWORD` | Optional. Anmeldung am Mailserver, beide oder keiner. |
| `SMTP_FROM`        | Absender, nötig mit `SMTP_HOST`: `lage@example.org` oder `Lageführung <lage@example.org>`. |

`W3W_API_KEY`, `TRACCAR_URL`, `TRACCAR_TOKEN`, `TRACCAR_USER`,
`TRACCAR_PASSWORD` und die `SMTP_*`-Angaben lassen sich statt hier auch im
Admin unter
**Einstellungen → Schlüssel für externe Dienste** hinterlegen:

- **Vorrang:** Ist die Umgebungsvariable gesetzt (nicht leer), gilt sie; der im
  Admin hinterlegte Wert ist dann unwirksam, die Einstellungen sagen das. Wer
  auf den Admin umstellen will, trägt den Wert dort ein und entfernt danach die
  Variable (Neustart nötig, weil die Umgebung nur beim Start gelesen wird).
- **Wirkung:** sofort, ohne Neustart; bei Traccar baut die App die Verbindung
  neu auf.
- **Schutz:** Die Werte liegen nur verschlüsselt in der Datenbank (Tabelle
  `service_keys`, AES-256-GCM mit `AUTH_ENCRYPTION_KEY`, der Name als Kontext)
  und damit auch in Sicherungen. Geheimnisse (Schlüssel, Token, Passwort)
  zeigt die Oberfläche nie wieder an, bei langen Werten höchstens die letzten
  vier Zeichen; URL und Benutzer stehen offen da. Ändern dürfen nur Admins,
  deren Sitzung mit zweitem Faktor entstand. Jede Änderung steht im
  Systemprotokoll, ohne den Wert. Geht `AUTH_ENCRYPTION_KEY` verloren oder
  wechselt er, lassen sich die Werte nicht mehr öffnen: Das Log nennt beim
  Start den Namen, der Schlüssel ist neu einzutragen.
- **Nicht im Admin:** Datenbank-URLs, `AUTH_ENCRYPTION_KEY`, `PROXY_SECRET`,
  `TRACCAR_ALLOW_HTTP` und alles andere hier bleiben bewusst
  Umgebungsvariablen.

### Kartenkacheln

Die Lagekarte braucht keinen Schlüssel. Der Browser lädt Kacheln nur von der
App (`/kacheln/<quelle>/…`, über Ansichtslinks `/view/<token>/kacheln/…`, in
der Mobilansicht `/m/<id>/kacheln/…`); die App holt sie bei amtlichen
Diensten und hält bis zu 3000 Kacheln eine Woche im Speicher. Je Konto und
Ansichtslink höchstens 1200 Kacheln pro Minute und 10 000 neu geholte in 24
Stunden; Kacheln aus dem Speicher zählen dabei nicht, und erreicht ein Konto
oder Ansichtslink die Tagesgrenze, steht das im Log.

Unten rechts wählt man den Kartenstil; der Browser merkt sich die Wahl.

| Stil | Quelle | Lizenz |
| ---- | ------ | ------ |
| Karte | basemap.de Web Raster Farbe (BKG, `sgx.geodatenzentrum.de`) | CC BY 4.0, „© GeoBasis-DE / BKG (Jahr) CC BY 4.0“ |
| Gelände | basemap.de mit Schummerung (Hillshade aus dem DGM5, BKG) | CC BY 4.0, wie oben |
| Luftbild (BW) | Digitale Orthophotos 20 cm (LGL Baden-Württemberg, `owsproxy.lgl-bw.de`, Dienst der Befliegungsjahre `WMS_LGL-BW_HIST_DOP_2020-2029`, neuester Jahrgang oben), ab Zoom 17 mit Straßennamen aus ALKIS | dl-de/by-2-0, „LGL-BW (Jahr) dl-de/by-2-0“ |

Beide Lizenzen erlauben Vervielfältigen und Zwischenspeichern mit
Quellenvermerk; den zeigt die Karte unten rechts für den gewählten Stil. Das
Luftbild deckt nur Baden-Württemberg ab, außerhalb bleibt die Fläche leer. Welche Jahrgänge es gibt, liest die App einmal am Tag aus den Capabilities
des Dienstes und legt die neuesten vier übereinander
(`src/server/tiles/aerial-years.ts`); ein neues Befliegungsjahr erscheint so
spätestens einen Tag, nachdem das LGL es freigibt. Antwortet der Dienst nicht,
bleibt es bei den zuletzt gelesenen Jahren (beim ersten Start 2022–2025). Der
Server muss `sgx.geodatenzentrum.de` und `owsproxy.lgl-bw.de` per HTTPS
erreichen.

### Patientenprotokoll: Schlüssel

Die Inhalte der Patientenprotokolle sind mit einem eigenen Schlüssel je
Rahmeneinsatz verschlüsselt (Spezifikation 20). Die Schlüssel liegen als
Dateien in `PATIENT_KEY_DIR`, je Rahmeneinsatz ein Verzeichnis, und sind
ihrerseits mit `AUTH_ENCRYPTION_KEY` verschlüsselt. Sie gehören nicht in die
Datenbank-Sicherungen: Nach Ablauf der Aufbewahrung von 10 Jahren wird der
Schlüssel vernichtet, und damit sind die Protokolle auch in alten Sicherungen
unlesbar.

- Das Volume `patient-keys` **getrennt von den Datenbank-Sicherungen sichern**.
  Ohne Schlüssel sind die Protokolle verloren.
- Sicherungen des Volumes nicht länger aufheben als nötig: Ein vernichteter
  Schlüssel ist erst weg, wenn er auch in keiner Sicherung des Volumes mehr
  steckt.
- Gelöscht wird automatisch: Die App prüft beim Start und danach täglich,
  welche Rahmeneinsätze seit mehr als 10 Jahren beendet sind, löscht deren
  Protokolle samt Verlauf, PDF/A und Lesezugriffs-Protokoll und vernichtet
  den Schlüssel. Das technische Einsatzprotokoll nennt nur die Zahl.
- Bei Ende des Rahmeneinsatzes entsteht je Protokoll ein PDF/A. Admin und
  Führung laden es auf der Seite „Patientenprotokolle“ einzeln oder alle als
  ZIP mit SHA-256-Prüfsummen herunter und legen es außerhalb der App
  revisionssicher ab.

**`AUTH_ENCRYPTION_KEY` unbedingt sichern**, getrennt von den
Datenbank-Backups. Geht er verloren oder wird er geändert, sind alle
TOTP-Einrichtungen und Wiederherstellungscodes ungültig: Niemand mit zweitem Faktor kann sich dann noch
anmelden, bis ein Admin dessen Zwei-Faktor-Anmeldung zurücksetzt, und den
Admins selbst bleibt nur der Weg über die Datenbank.

Mit Traccar meldet sich der Server bei Traccar an, empfängt Positionen über
dessen WebSocket und fragt bei getrenntem WebSocket alle 15 Sekunden die
REST-API ab, bis die Verbindung von selbst wieder steht. Der Browser spricht nie
mit Traccar; die Zugangsdaten bleiben auf dem Server. Die App sollte einen
eigenen Traccar-Benutzer bekommen, nur lesend und nur mit den Geräten, die sie
braucht. Eine halbe Traccar-Konfiguration (URL ohne Zugangsdaten oder
umgekehrt) verhindert nie den Start: Traccar bleibt aus, das Log warnt mit
`Traccar bleibt aus: …` und Admins sehen den Grund auf der Einsatzübersicht.

### What3Words

What3Words stellt Einsatzorganisationen einen kostenlosen Tarif bereit
(Umwandlung What3Words ↔ Koordinaten). **Jede Einheit beantragt ihren eigenen
Schlüssel** unter <https://accounts.what3words.com> und hinterlegt ihn im
Admin unter Einstellungen oder setzt ihn als `W3W_API_KEY` auf ihrem Server;
ein Schlüssel steht nie im Repository und wird
nicht weitergegeben.

- Der Schlüssel bleibt auf dem Server: Er geht nur im Header `X-Api-Key` an
  What3Words, nie in einer URL, und erscheint in keinem Log, keiner
  Fehlermeldung und keiner Antwort an den Browser.
- Gefragt wird nur auf Knopfdruck angemeldeter Nutzer („What3Words“ in der
  Standortanzeige, „Auflösen“ in der Kartensuche), mit höchstens vier Anfragen
  je Sekunde. Ansichtslinks bieten What3Words nicht an.
- Ohne Schlüssel startet der Server wie sonst. Das Log warnt einmal, Admins
  sehen den Hinweis auf der Einsatzübersicht, und die Oberfläche sagt an den
  What3Words-Knöpfen „What3Words ist nicht eingerichtet.“
- Lehnt What3Words eine Anfrage ab (Kontingent, Tarif, Schlüssel), zeigt die
  Oberfläche einen kurzen Hinweis; das Log nennt nur den Fehlercode.

Jedes Passwort, auch das des ersten Admins, muss 12 Zeichen bis 72 Byte lang
sein (ein Umlaut zählt als zwei Byte) und darf nicht dem Benutzernamen
entsprechen, ohne Beachtung der Groß- und Kleinschreibung. Benutzernamen sind
eindeutig, ebenfalls ohne Beachtung der Groß- und Kleinschreibung.

## Entwicklung

```sh
npm run check     # Typprüfung, Lint und Tests; muss vor jedem Abschluss grün sein
npm run format    # Biome-Formatierung anwenden
npm run test:watch
```

Datenbanktests brauchen ein Wegwerf-PostgreSQL, das seine Daten im Speicher
hält:

```sh
docker compose -f compose.test.yaml up -d    # localhost:5437
```

Jeder Test bekommt eine eigene Datenbank, geklont aus einer migrierten Vorlage;
die Entwicklungsdatenbank bleibt unberührt. Mit `TEST_DATABASE_URL` lässt sich
ein anderer Server nutzen. Tests ohne Datenbank laufen auch ohne den Container.

### Testkonten und Testdaten

Für Browser-Checks legt `npm run dev:seed` reproduzierbare Testkonten und einen
Rahmeneinsatz an, idempotent, also beliebig oft aufrufbar:

| Konto                | Rolle   | Zweiter Faktor |
| -------------------- | ------- | -------------- |
| `admin@dev.local`    | Admin   | TOTP           |
| `fuehrung@dev.local` | Führung | TOTP           |
| `DEVMiaMitarbeit`    | Helfer  | –              |

Das Passwort kommt aus `DEV_SEED_PASSWORD`, das TOTP-Geheimnis (Base32) aus
`DEV_SEED_TOTP_SECRET`; ohne sie gelten feste Werte, die nur lokal taugen.
Den Code für die Anmeldung gibt `npm run dev:totp [admin|fuehrung]` aus
(Standard `admin`); ist der aktuelle schon verbraucht, wartet er auf den
nächsten. Der zweite Faktor wird nicht umgangen: Das Script meldet jedes Konto
über die normalen Server-Funktionen an und richtet dabei TOTP ein wie die
Login-Seite, nur mit festem Geheimnis, verschlüsselt wie sonst auch. System-
und technisches Protokoll füllen sich wie im echten Betrieb.

Dazu entsteht der Rahmeneinsatz „Übung Dev“ mit drei eingesetzten Fahrzeugen
aus den Stammdaten (fehlen welche, legt das Script „Dev RTW 1“ usw. an) und je
einem Einsatz mit Einsatzstelle unerledigt, laufend und abgeschlossen;
der Helfer `DEVMiaMitarbeit` (Gliederung „OV Dev“) ist dort als
Führungsassistenz eingeteilt. Ein offener „Übung Dev“ bleibt bei
weiteren Aufrufen unverändert; wer frische Testdaten will, schließt ihn ab und
ruft das Script erneut auf. Vorhandene Testkonten bringt jeder Aufruf zurück
auf Rolle und Passwort, aktiviert und entsperrt sie.

Beide Scripts brechen mit einer Meldung ab, wenn `NODE_ENV=production` gesetzt
ist oder `DATABASE_URL` nicht auf `localhost`, `127.0.0.1` oder `::1` zeigt.
Sie liegen unter `scripts/dev/` und gehören weder zum Produktions-Image noch zum
Start des Containers.

## Betrieb

Das [Dockerfile](Dockerfile) baut ein Produktions-Image.
[compose.prod.yaml](compose.prod.yaml) zeigt ein Setup mit externer Datenbank
und startet daraus drei Dienste:

- `migrate` läuft bei jedem `docker compose up` einmal vor der App und endet
  dann: Er führt die Migrationen aus und legt bei Bedarf den ersten Admin an.
  `ADMIN_PASSWORD` braucht er nur, solange es keine Benutzer gibt; danach
  gehört es aus der `.env`.
- `app` ist der Server auf Port 3000, mit einem Volume für Uploads unter
  `/data/uploads`. Er startet erst nach erfolgreicher Migration und gilt als
  gesund, sobald er antwortet; `docker compose up --wait` wartet also auf
  Migrationen und Start.
- `backup` läuft nur auf Abruf (siehe „Sicherung und Wiederherstellung“).

Für einen eigenen Server (Ubuntu 24.04 oder 26.04) richtet
[deploy/server-einrichten.sh](deploy/server-einrichten.sh) alles Weitere ein:
Updates, Firewall, Docker, SSH nur mit Schlüssel (ed25519 oder FIDO2), dazu unter
`/opt/infra` Postgres mit TLS und den drei Rollen sowie Caddy
([deploy/infra/](deploy/infra/)), die `.env` mit allen Geheimnissen, die
stündliche Sicherung per cron und den Update-Dienst für Updates aus dem Admin
(siehe „Updates“). `--help` zeigt die Optionen. SSH lässt sich danach auf
WireGuard beschränken (siehe „SSH nur über WireGuard“).

Die Trennung hat einen Grund: Nur `migrate` und `backup` bekommen
`MIGRATION_DATABASE_URL`, den Zugang des Eigentümers der Datenbank, und nur
`migrate` das Passwort des ersten Admins. Der Server kennt beides nicht. Wer
die App übernimmt, hat damit die Rechte ihrer Rollen, nicht die des
Eigentümers: Er kann Daten lesen und schreiben, aber keine Tabelle ändern und
keinen Schutz-Trigger entfernen, und das Volume der Sicherungen sieht er
nicht. Das trägt nur mit einer eigenen Laufzeit-Rolle in `DATABASE_URL`; mit
einer einzigen Rolle für alles bleibt die App Eigentümer.

Scheitert die Migration, startet die App nicht: `docker compose up` endet mit
einem Fehler, und `docker compose -f compose.prod.yaml logs migrate` zeigt den
Grund. Nach einem Neustart des Hosts startet Docker nur den Server wieder; die
Migration läuft erst beim nächsten `docker compose up`.

Ohne Compose geht es weiter in einem einzigen Container: Ohne Argument führt
das Image die Migrationen aus, legt bei Bedarf den ersten Admin an und startet
den Server (`migrate` oder `serve` als Argument wählen einen der Schritte).
Dann kennt allerdings auch der Server die URL des Eigentümers; ist
`MIGRATION_DATABASE_URL` gesetzt, warnt der Start in Produktion davor.

Die Archiv-PDFs abgeschlossener Rahmeneinsätze liegen in der Datenbank
(`frame_operation_archives`) und sind damit im Datenbank-Backup enthalten. Die
eingebettete Schrift Liberation Sans liegt unter
[src/server/archive/fonts/](src/server/archive/fonts/) (SIL Open Font License
1.1). Ob ein Archiv PDF/A-konform ist, prüft die CI mit veraPDF
(`npm run ci:archive-sample`).

Der Container läuft als unprivilegierter Benutzer `node` (UID 1000), das
Upload-Volume muss daher UID 1000 gehören. Ein neues Volume tut das
automatisch: Das Image legt `/data/uploads` mit Besitzer `node` an, und Docker
übernimmt das beim ersten Einhängen in ein leeres Volume.

### SSH nur über WireGuard

[deploy/wireguard-einrichten.sh](deploy/wireguard-einrichten.sh) macht Port
22 nur noch über ein eigenes WireGuard-Netz erreichbar (wg0, Server
`10.73.0.1`). Von außen sieht man dann nur noch UDP 51820, und WireGuard
antwortet auf nichts ohne gültigen Schlüssel. Im Tunnel liegt nur der Server;
der übrige Verkehr der Geräte läuft wie bisher.

Der Ablauf hält Port 22 offen, bis SSH über WireGuard nachweislich geht:

1. Hetzner-Konsole → Firewalls → eingehend **UDP 51820** erlauben (TCP 22
   bleibt vorerst). Für den Notfall ein root-Passwort setzen und in den
   Passwort-Manager legen: `sudo passwd root`. Es gilt nur an der Konsole in
   der Hetzner-Oberfläche; SSH lässt root und Passwörter weiter nicht zu.
2. `sudo bash /opt/einsatz/deploy/wireguard-einrichten.sh einrichten`
3. Geräte hinzufügen:
   - Handy: `… peer handy` zeigt einen QR-Code für die WireGuard-App
     („Tunnel hinzufügen → QR-Code scannen“). Der private Schlüssel wird nur
     dieses eine Mal angezeigt und nicht gespeichert.
   - Laptop: Schlüssel dort erzeugen (`wg genkey | tee wg.key | wg pubkey`,
     unter Windows/macOS in der WireGuard-App „Leeren Tunnel hinzufügen“),
     dann `… peer laptop --pubkey <öffentlicher Schlüssel>`; die angezeigte
     Konfiguration übernehmen und den privaten Schlüssel eintragen.
4. Am Gerät WireGuard einschalten und testen: `ssh nutzer@10.73.0.1`.
5. In dieser Sitzung über WireGuard: `… abschliessen`. Das schließt 22 in ufw
   außer auf wg0 und erlaubt SSH nur noch aus `10.73.0.0/24` (`AllowUsers
   nutzer@10.73.0.0/24`). Ohne Bestätigung nimmt der Server das nach
   10 Minuten von selbst zurück.
6. In einem **neuen** Terminal über WireGuard anmelden: `… bestaetigen`.
7. Hetzner-Konsole → Firewalls → die Regel für **TCP 22** löschen.

Jedes Gerät bekommt zusätzlich einen PresharedKey; er steht in der
angezeigten Konfiguration (mit `--pubkey` als eigene Zeile zum Eintragen in
der App). `… psk laptop` erzeugt einen neuen, auch für Geräte, die noch ohne
angelegt sind; der alte gilt dann sofort nicht mehr.

`… peers` zeigt die Geräte mit letztem Handshake, `… peer-entfernen handy`
sperrt ein verlorenes Gerät sofort. Ein erneuter Lauf von
`server-einrichten.sh` behält die Einschränkung bei.

**Notfall** (WireGuard geht nicht mehr): In der Hetzner-Oberfläche den Server
öffnen → „Konsole“, als root mit dem Notfall-Passwort anmelden und
`bash /opt/einsatz/deploy/wireguard-einrichten.sh zuruecknehmen` aufrufen,
dann in der Hetzner-Firewall TCP 22 wieder erlauben. Ohne Notfall-Passwort:
Hetzner-Oberfläche → Rescue → „Root-Passwort zurücksetzen“, dann wie eben.

### Weitere Server-Admins

Ein Server-Admin kommt an alles auf dem Server: Einsatz, Traccar, die
Datenbanken, die Sicherungen und die Schlüssel des Patientenprotokolls. Eine
Trennung nach Diensten gibt es auf einem Host nicht (sudo und Docker sind
root). Wer nur eine Anwendung verwalten soll, wird dort Admin (in Einsatz
bzw. in der Traccar-Oberfläche) und bekommt keinen SSH-Zugang.

[deploy/server-admin.sh](deploy/server-admin.sh) legt weitere Admins an,
jeden mit eigenem Login, eigenem SSH-Schlüssel und eigenem WireGuard-Gerät,
damit sich ein Zugang einzeln sperren lässt:

1. Die Person erzeugt auf ihrem Rechner einen SSH-Schlüssel mit Passphrase
   (`ssh-keygen -t ed25519`, mit Hardware-Schlüssel `-t ed25519-sk`) und in
   der WireGuard-App einen leeren Tunnel. Sie schickt beide **öffentlichen**
   Schlüssel; die privaten bleiben bei ihr.
2. `sudo bash /opt/einsatz/deploy/server-admin.sh hinzufuegen mmuster --ssh
   'ssh-ed25519 AAAA… mm@laptop' --wireguard '<öffentlicher Schlüssel>'`
   legt den Login an (ohne Passwort, sudo ohne Passwort), nimmt ihn in
   `AllowUsers` auf (mit derselben Einschränkung auf `10.73.0.0/24`) und
   zeigt die WireGuard-Konfiguration für die Person.
3. Die Person trägt sie in der App ein und testet `ssh mmuster@10.73.0.1`
   und `sudo -v`.

`… schluessel mmuster '<Schlüssel>'` trägt einen weiteren SSH-Schlüssel ein,
`… hinzufuegen mmuster … --geraet mmuster-handy` ein weiteres Gerät, `… liste`
zeigt alle Logins. `… entfernen mmuster` sperrt sofort: aus `AllowUsers`,
sudo weg, Konto abgelaufen, Sitzungen beendet, WireGuard-Geräte `mmuster`
und `mmuster-*` entfernt. Erneute Läufe von `server-einrichten.sh` und
`wireguard-einrichten.sh` behalten die weiteren Admins bei.

### Traccar auf demselben Server

[deploy/traccar.sh](deploy/traccar.sh) betreibt Traccar neben der App, in
`/opt/traccar` mit eigener Postgres-Datenbank (Netz `traccar_db` ohne Weg
nach draußen; Image wählbar, etwa Timescale für einen Umzug). Traccar teilt nur mit Caddy ein Netz (`traccar_network`) und
erreicht die App nicht. Caddy stellt unter einer eigenen Subdomain die
Weboberfläche bereit und nimmt dort auch die Positionen der
Traccar-Client-App (Protokoll OsmAnd) per HTTPS an; die App spricht Traccar
über Caddy im Docker-Netz an (`TRACCAR_URL=http://traccar-intern:8082`, dazu
`TRACCAR_ALLOW_HTTP=true`), der Weg verlässt den Server nicht.

- `sudo bash /opt/einsatz/deploy/traccar.sh einrichten --domain traccar.example.org`
  legt alles an, startet Traccar, legt bei leerer Datenbank einen Admin und
  immer den nur lesenden Benutzer `einsatz-app` an und schaltet die
  Registrierung aus. Das Script selbst spricht Traccar mit dem Token des
  Dienstkontos an (`TRACCAR_SERVICE_TOKEN` in `/opt/traccar/.env`), so stört
  die Zwei-Faktor-Anmeldung der Admins nicht. Zugangsdaten
  stehen danach in `/root/traccar-geheimnisse.txt`. Ältere Fassungen von
  `compose.yaml` und `Caddyfile` in `/opt/infra` ersetzt es durch die aus
  dem Repository (die alte bleibt als `….vorher-DATUM`).
- **Ports:** Tracker senden an einen Port je Protokoll. `… protokolle
  teltonika,gt06` (oder die Ports, `5027,5023`) öffnet genau diese und
  schließt alle anderen; ohne Liste zeigt es den Stand. Docker veröffentlicht Ports an ufw vorbei, darum
  veröffentlicht Compose nur diese (`/opt/traccar/compose.override.yaml`,
  vom Script geschrieben), nur TCP. In der Hetzner-Firewall dieselben Ports
  freigeben.
- **Umzug mit allem** (Verlauf, Benutzer, Einstellungen, Branding): von
  einem Traccar mit Postgres, dessen Sicherung (`traccar_*.dump` und
  `traccar-config_*.tgz` mit `compose.yaml`, `.env`, `override/`) in einem
  restic-Repository auf der Storage Box liegt: `… holen --repo NAME`
  (auf einer anderen Storage Box mit `--storagebox uNNN`: Das Script legt
  dafür einen Schlüssel nur für den Umzug an, sagt, wie er dort hinterlegt
  wird, und löscht ihn danach)
  übernimmt `override/` und die Umgebung (nach `traccar.env` und `db.env`),
  stellt das Image der Datenbank um und legt den Dump bereit; dann
  `… zurueckspielen /var/lib/einsatz/traccar/umzug.dump --ja` (mit
  Timescale-Vorbereitung) und `… einrichten --protokolle PORTS`.
- **Speicherort der Datenbank:** Images bis Postgres 17 (etwa Timescale)
  legten ihre Daten früher neben `traccar_pgdata` in ein namenloses Volume;
  nach `docker compose down` startete Traccar dann mit leerer Datenbank.
  `… datenbank-umziehen [--image timescale/timescaledb:2.32.3-pg17]` sichert,
  zieht die Daten um und aktualisiert auf Wunsch das Image. Neue
  Installationen brauchen das nicht.
- **Umzug nur der Geräte:** `… uebernehmen --von https://traccar.alt.example.org`
  holt Gruppen und Geräte über die API (ohne Verlauf) und zeigt, welche
  Protokolle sie dort benutzt haben.
- **Sicherung:** `deploy/extern-sichern.sh sichern` sichert stündlich auch
  die Datenbank von Traccar (`pg_dump` nach `/var/lib/einsatz/traccar`,
  Repository `einsatz-sicherungen`, Tag `traccar`); `pruefen` liest sie zur
  Probe zurück. Wiederherstellen: Datei mit restic zurückholen, dann
  `… zurueckspielen`.
- Neue Geräte der App zeigen: `… app-rechte` (oder das Gerät einer Gruppe
  geben, die `einsatz-app` schon sieht).
- Die Weboberfläche ist öffentlich: Für jeden Benutzer mit Schreibrechten in
  Traccar die Zwei-Faktor-Anmeldung einschalten (Konto → Einstellungen).

### Reverse-Proxy: HTTP/2 und Live-Verbindungen

Jede offene Lageansicht und jedes Kartenfenster hält eine Live-Verbindung
(Server-Sent Events) zum Server offen. Über HTTP/1.1 erlauben Browser nur sechs
Verbindungen je Server; mit Haupt- und Kartenfenster und ein paar weiteren Tabs
blockiert das sonst normale Anfragen. Der Reverse-Proxy vor der App muss daher
**HTTP/2** sprechen und die Antworten der Live-Verbindungen **nicht puffern**.
Mit Caddy genügt:

```caddy
lage.example.org {
	reverse_proxy app:3000 {
		flush_interval -1
	}
}
```

Caddy spricht HTTP/2 über TLS von selbst; `flush_interval -1` reicht jedes
Ereignis sofort durch. Andere Proxys brauchen das Gleiche (bei nginx etwa
`http2 on;` und `proxy_buffering off;` für `/rahmeneinsaetze/*/events`).

### Reverse-Proxy: Zugriffslog ohne Tokens

Ansichtslinks (`/view/…`), Einrichtungslinks (`/einrichten/…`), Raumcodes
(`/raum/anmelden/…`) und die Einmal-Codes der Patientengeräte
(`/patienten/anmelden/…`) tragen ihr Token im Pfad. Caddy schreibt ohne
`log`-Direktive kein Zugriffslog. Wer eines braucht, lässt diese Pfade darin
kürzen, etwa mit

```caddy
log {
	format filter {
		request>uri regexp ^/(view|einrichten|raum/anmelden|patienten/anmelden)/[^/?]+ /$1/…
	}
}
```

Die App setzt `X-Robots-Tag: noindex` und liefert eine `robots.txt`, die alles
sperrt.

### Reverse-Proxy: Client-IP für das Anmelde-Limit

Das Anmelde-Limit zählt Fehlversuche je Client-IP. Die App liest sie aus
`X-Forwarded-For`: Jeder Proxy hängt rechts die Adresse an, von der er die
Anfrage bekam, und `TRUSTED_PROXY_HOPS` sagt, wie viele Proxys vor der App
stehen (Standard 1: nur Caddy; mit Gateway oder Tunnel davor 2). Der so
vielte Eintrag von rechts gilt als Client-IP.

Dafür muss gelten:

- Die App ist **nur über diese Proxys** erreichbar. `compose.prod.yaml`
  veröffentlicht deshalb keinen Port. Wäre sie direkt erreichbar, könnte jeder
  Client die gezählte Adresse selbst wählen und das Limit umgehen.
- `TRUSTED_PROXY_HOPS` stimmt. Ist die Zahl zu klein, zählt die Adresse eines
  Proxys, und alle Nutzer teilen sich einen Zähler: 20 Fehlversuche in fünf
  Minuten sperren dann die Anmeldung für alle. Ist sie zu groß, wählt der
  Client die Adresse.
- Kommt eine Anfrage ohne `X-Forwarded-For` an, warnt die App in Produktion
  im Log.

Caddy setzt `X-Forwarded-For` von selbst. Steht davor ein weiterer Proxy,
muss Caddy ihm vertrauen (`trusted_proxies`), sonst verwirft Caddy dessen
Eintrag.

`compose.prod.yaml` hängt die App ins geteilte `service_network`. Jeder andere
Container dort erreicht sie direkt auf Port 3000, am Proxy vorbei. Dagegen
hilft `PROXY_SECRET`: ein Geheimnis (etwa `openssl rand -base64 32`), das
Caddy bei jeder Anfrage mitschickt. Anfragen ohne das richtige Geheimnis
teilen sich einen gemeinsamen Zähler; ihr `X-Forwarded-For` zählt nicht. Ohne
`PROXY_SECRET` warnt die App in Produktion beim Start.

```caddy
lage.example.org {
	reverse_proxy app:3000 {
		flush_interval -1
		header_up X-Einsatz-Proxy {env.PROXY_SECRET}
	}
}
```

`header_up` ersetzt einen vom Client geschickten Header gleichen Namens.

### Betrieb im ELW: zwei Plätze, je zwei Bildschirme

Spezifikation 17 ([changes/backlog/17-mehrfensterbetrieb-elw.md](changes/backlog/17-mehrfensterbetrieb-elw.md)):

1. Die App an jedem Platz in Edge oder Chrome installieren („App
   installieren“). Sie läuft dann ohne Browserleiste und merkt sich Größe und
   Bildschirm jedes Fensters.
2. Jede Person meldet sich mit dem **eigenen Konto** an; beide Fenster eines
   Platzes teilen die Anmeldung. Ein gemeinsames ELW-Konto ist nicht
   vorgesehen, denn der Urheber im ETB muss stimmen.
3. Rahmeneinsatz öffnen und **„Karte“** oben in der Lageansicht klicken (oder
   Rechtsklick auf das App-Symbol → „Kartenfenster“). Das Kartenfenster auf den
   zweiten Bildschirm legen; es folgt dem Rahmeneinsatz des Hauptfensters.
   Solange es offen ist, zeigt das Hauptfenster ETB, Stärke, Fahrzeuge und
   Einsätze in voller Breite.
   Das Kartenfenster gehört zum Hauptfenster: Schließt man das Hauptfenster,
   schließt es sich mit. Das Hauptfenster fragt vor dem Schließen oder
   Neuladen nach, solange der Rahmeneinsatz läuft.
4. Ein im Hauptfenster geöffneter oder angelegter Einsatz erscheint in der
   Karte dieses Platzes; das **Schloss** in den Kartenknöpfen hält den
   Ausschnitt fest. Der andere Platz behält seinen Ausschnitt, sieht die
   Änderungen aber live.

5. Für einen weiteren Bildschirm (Monitor, Fernseher, Tablet) **„Dashboard“**
   in der Lageansicht klicken (oder Startseite → „Dashboard in weiterem
   Fenster“, oder Rechtsklick auf das App-Symbol → „Dashboard“). Es zeigt die
   Lage aus frei angeordneten Bausteinen und folgt dem Hauptfenster. Admin und
   Führung stellen Dashboards mit „Bearbeiten“ zusammen; Vollbild, Zoom und
   dunkle Darstellung merkt sich jedes Gerät. Spezifikation 23
   ([changes/backlog/23-dashboard.md](changes/backlog/23-dashboard.md)).

Fenster eines Platzes verständigen sich nur im Browser (`BroadcastChannel`),
nicht über den Server.

### Betrieb in der UHS: Netz und Papier-Rückfall

Patientenprotokoll und Belegungstafel arbeiten **nur mit Verbindung zum
Server**. Gesundheitsdaten werden bewusst nicht auf dem Gerät
zwischengespeichert (Spezifikation 20 und 21). Fällt das Netz aus, steht die
digitale Dokumentation in der UHS still. Darum:

1. **Netz in der UHS absichern.** Bei Großveranstaltungen ist das Mobilnetz
   oft als Erstes überlastet. Ein eigener LTE/5G-Router in der UHS (am besten
   mit zweiter SIM eines anderen Netzes) und WLAN für die Tablets sind
   wirksamer als jedes Handy im eigenen Netz. Router vor dem Dienst testen.
2. **Papier bereithalten.** Je UHS einen Stapel Papier-Patientenprotokolle der
   Gliederung und einen Stift je Platz. Ein Patient, der ohne Netz kommt, wird
   auf Papier dokumentiert; die Belegung führt die UHS-Leitung so lange auf
   einer Tafel oder einem Zettel.
3. **Nacherfassen, wenn das Netz zurück ist.** Auf dem Gerät „Patient
   erfassen“ mit dem Haken **„Papierprotokoll nacherfassen“**: Das Protokoll trägt dann das
   Kennzeichen „nacherfasst“, auch im PDF/A. Das Papier wird wie bisher
   abgelegt, bis die Datenschutzregel der Gliederung etwas anderes sagt.
4. **ETB weiterschreiben.** Die Lageansicht im ELW schreibt ETB-Einträge auch
   offline weiter (Spezifikation 21). Die Einsatzleitung vermerkt dort den
   Ausfall in der UHS und wann wieder digital dokumentiert wird.

### Sicherung und Wiederherstellung

`npm run backup` sichert **Datenbank und Uploads** in ein Verzeichnis
`einsatz-<Zeit>` unter `BACKUP_DIR` (im Container das Volume `backups`):
`datenbank.dump.enc` (pg_dump, Custom-Format), `uploads.tar.gz.enc` und
`sicherung.json` mit Zeitpunkt, Migrationsstand, SHA-256 der beiden
Dateien und den Angaben zur Verschlüsselung. Beide Dateien sind mit
AES-256-GCM verschlüsselt, mit einem aus `AUTH_ENCRYPTION_KEY` abgeleiteten
Schlüssel; ohne ihn lässt sich eine Sicherung weder prüfen noch
zurückspielen. Ältere Sicherungen ohne Verschlüsselung (`datenbank.dump`,
`uploads.tar.gz`) gehen weiterhin. Danach bleiben nur die `BACKUP_KEEP` neuesten. Eine abgebrochene
Sicherung bleibt als `….unfertig` liegen und zählt nie. Die Archiv-PDFs
abgeschlossener Rahmeneinsätze liegen in der Datenbank und sind damit dabei.

**Nicht** in der Sicherung: die `.env` und vor allem **`AUTH_ENCRYPTION_KEY`**.
Beides getrennt aufbewahren, etwa im Passwort-Manager der Einheit: Ohne den
Schlüssel lässt sich keine Sicherung zurückspielen, und auch keine
Zwei-Faktor-Anmeldung (siehe Konfiguration). Wird der Schlüssel gewechselt,
sind ältere Sicherungen nur mit dem alten Schlüssel lesbar; ihn deshalb so
lange aufheben wie die Sicherungen.

```sh
# Sicherung anlegen (z. B. per cron/systemd-Timer stündlich während eines Einsatzes)
docker compose -f compose.prod.yaml run --rm -T backup
# Sicherungen auflisten, die neueste (oder eine benannte) prüfen
docker compose -f compose.prod.yaml run --rm -T backup list
docker compose -f compose.prod.yaml run --rm -T backup verify
```

Die Sicherung läuft als eigener Dienst `backup` mit dem Zugang des Eigentümers
der Datenbank; `run --rm` startet dafür einen Container und räumt ihn danach
weg. Das Volume `backups` hängt nur an diesem Dienst, nicht an der App.

Mit `17 * * * *` im cron des Hosts und `BACKUP_KEEP=48` liegen die letzten zwei
Tage stündlich vor. **Die Sicherungen gehören zusätzlich weg vom Server**:
Ein Backup auf derselben Platte hilft nicht, wenn der Server ausfällt.

#### Externe Sicherung (Hetzner Storage Box)

[deploy/extern-sichern.sh](deploy/extern-sichern.sh) schiebt stündlich (cron,
`:47`, eine halbe Stunde nach der Sicherung der App) zwei Volumes mit restic
auf eine Hetzner Storage Box, in **zwei getrennte Repositories mit je eigenem
Passwort**:

| Repository | Volume | Inhalt |
| ---------- | ------ | ------ |
| `einsatz-sicherungen` | `einsatz_backups` | die verschlüsselten Sicherungen von Datenbank und Uploads |
| `einsatz-schluessel` | `einsatz_patient-keys` | die Schlüssel der Patientenprotokolle |

Beide behalten 30 Tage (aufgeräumt wird einmal am Tag um 3 Uhr). Länger
nicht, denn ein nach 10 Jahren vernichteter Schlüssel ist erst weg, wenn er in
keiner Sicherung mehr steckt. Wer nur an eines der Repositories kommt, hat
entweder verschlüsselte Protokolle ohne Schlüssel oder Schlüssel ohne
Protokolle; beides ist zusätzlich mit `AUTH_ENCRYPTION_KEY` verschlüsselt.

Einrichten, einmal als root, nachdem in der Hetzner-Konsole bei der Storage
Box „SSH-Support“ eingeschaltet ist. „Externe Erreichbarkeit“ bleibt aus:
Ein Server bei Hetzner erreicht die Storage Box auch so, von außerhalb des
Hetzner-Netzes dann niemand. Eine Anbindung über ein privates Cloud-Netzwerk
bietet Hetzner für Storage Boxen nicht an.

```sh
sudo bash /opt/einsatz/deploy/extern-sichern.sh einrichten --storagebox u123456
```

Das Script erzeugt einen eigenen SSH-Schlüssel (`/etc/einsatz`), hinterlegt
ihn mit `install-ssh-key` auf der Storage Box (fragt dafür einmal deren
Passwort), legt beide Repositories an, richtet cron ein und sichert ein erstes
Mal. Die beiden restic-Passwörter stehen danach in
`/root/einsatz-storagebox-geheimnisse.txt`: in den Passwort-Manager, dann die
Datei löschen. **Ohne sie, `AUTH_ENCRYPTION_KEY` und das Passwort der Storage
Box lässt sich nach einem Ausfall des Servers nichts zurückholen.**

```sh
sudo bash /opt/einsatz/deploy/extern-sichern.sh status    # letzte Sicherung, Snapshots
sudo bash /opt/einsatz/deploy/extern-sichern.sh pruefen   # Rücksicherungstest
```

**Rücksicherungstest einmal im Monat** (cron, am 1. um 4:23) **und vor jedem
größeren Update:**
`pruefen` prüft beide Repositories (mit 5 % der Daten), holt die neueste
Sicherung der App und alle Schlüssel in ein Wegwerf-Verzeichnis und öffnet sie
im Image der App mit `AUTH_ENCRYPTION_KEY` (`backup verify`, `npm run
patient:keys -- verify`). Läuft Traccar auf dem Server, liest `pruefen` auch
dessen Dump einmal ganz. Danach ist das Verzeichnis wieder weg. Eine
Warnung zur Zahl der Schlüssel heißt nur, dass seit der letzten externen
Sicherung ein Rahmeneinsatz einen Schlüssel bekam.

Sicherung und Prüfung schreiben nach `/var/log/einsatz-extern-sichern.log`; `status` nennt
den letzten erfolgreichen Lauf. `patientenprotokoll-einschalten.sh`
verweigert das Einschalten, wenn die letzte externe Sicherung älter als zwei
Stunden ist. Die stündliche Sicherung gilt außerdem nur dann als gelungen,
wenn die neueste Sicherung der App höchstens zwei Stunden alt ist; sonst
schöbe sie nur alte Stände weg.

**Melden, wenn etwas ausbleibt oder scheitert**, über
[healthchecks.io](https://healthchecks.io) (kostenloser Tarif reicht) oder
eine eigene Instanz. Dort zwei Checks anlegen:

| Check | Schedule | Grace Time |
| ----- | -------- | ---------- |
| Einsatz: externe Sicherung | Cron `47 * * * *`, Zeitzone Europe/Berlin | 30 Minuten |
| Einsatz: Rücksicherungstest | Cron `23 4 1 * *`, Zeitzone Europe/Berlin | 1 Stunde |

Dann die beiden Ping-URLs eintragen (sie stehen nur in
`/etc/einsatz/extern-sichern.env`, nicht im Repository):

```sh
sudo bash /opt/einsatz/deploy/extern-sichern.sh healthchecks \
  https://hc-ping.com/<uuid-sicherung> https://hc-ping.com/<uuid-pruefung>
sudo bash /opt/einsatz/deploy/extern-sichern.sh cron   # Monatsprüfung in cron, falls noch nicht da
```

Jeder Lauf meldet Start, Ende und Exit-Code; bei einem Fehler steht das Ende
der Ausgabe im Check. Bleibt ein Lauf aus (Server aus, cron kaputt), meldet
healthchecks.io das nach der Grace Time. Ist healthchecks.io nicht
erreichbar, läuft die Sicherung trotzdem.

**Nach einem Ausfall des Servers** (neuer Server, `server-einrichten.sh`
gelaufen, `AUTH_ENCRYPTION_KEY` aus dem Passwort-Manager in die neue `.env`):

1. App einmal starten, damit die Volumes entstehen, dann anhalten:
   `docker compose -f compose.prod.yaml up -d --wait && docker compose -f compose.prod.yaml stop app`.
2. Zugang zur Storage Box wie oben einrichten. Liegt
   `/etc/einsatz/extern-sichern.env` noch nicht vor, legt
   `extern-sichern.sh einrichten` sie an; die beiden Passwörter vorher aus dem
   Passwort-Manager nach `/etc/einsatz/restic-sicherungen.passwort` und
   `/etc/einsatz/restic-schluessel.passwort` schreiben (`chmod 600`), dann
   findet das Script die vorhandenen Repositories, statt neue anzulegen. Es
   sichert dann nichts und richtet noch kein cron ein, damit keine Sicherung
   der leeren Volumes zur neuesten wird.
3. Schlüssel und Sicherungen zurück in die Volumes, jeweils ohne die Pfade
   des alten Servers:
   ```sh
   . /etc/einsatz/extern-sichern.env
   SSH="sftp.command=ssh -F /etc/einsatz/storagebox-ssh.conf einsatz-storagebox -s sftp"
   restic -r "$REPO_SCHLUESSEL" --password-file /etc/einsatz/restic-schluessel.passwort -o "$SSH" \
     restore --host einsatz latest:/var/lib/docker/volumes/einsatz_patient-keys/_data \
     --target /var/lib/docker/volumes/einsatz_patient-keys/_data
   restic -r "$REPO_SICHERUNGEN" --password-file /etc/einsatz/restic-sicherungen.passwort -o "$SSH" \
     restore --host einsatz latest:/var/lib/docker/volumes/einsatz_backups/_data \
     --target /var/lib/docker/volumes/einsatz_backups/_data
   ```
4. Die neueste Sicherung wie unten beschrieben in die (neue, leere)
   Datenbank zurückspielen.
5. Externe Sicherung wieder einschalten:
   `sudo bash /opt/einsatz/deploy/extern-sichern.sh cron`.

Die Hetzner-Backups des Servers (bis zu sieben Tage) enthalten beide Volumes
ebenfalls; sie ersetzen die Storage Box nicht, weil sie mit dem Konto und dem
Rechenzentrum des Servers stehen und fallen.

**Zurückspielen** geht nur in eine **leere** Datenbank und ein leeres
Upload-Volume – so mischt sich nie ein alter mit einem neuen Stand:

1. App anhalten: `docker compose -f compose.prod.yaml stop app`.
2. Neue, leere Datenbank anlegen (z. B. `createdb einsatz_wieder`) und
   `DATABASE_URL` in der `.env` darauf zeigen lassen, mit eigenen Rollen auch
   `MIGRATION_DATABASE_URL` und `PATIENT_DATABASE_URL`; bei Bedarf ein neues,
   leeres Upload-Volume.
3. Sicherung prüfen und zurückspielen:
   ```sh
   docker compose -f compose.prod.yaml run --rm backup restore einsatz-2026-12-03T113012Z --ja
   ```
4. App starten: `docker compose -f compose.prod.yaml up -d --wait`. Dabei
   bringt der Dienst `migrate` eine ältere Sicherung auf den aktuellen Stand.
5. Mit dem gesicherten `AUTH_ENCRYPTION_KEY` funktioniert die
   Zwei-Faktor-Anmeldung wie vorher.

Einmal im Quartal und vor jedem größeren Update eine Sicherung probeweise in
eine Wegwerf-Datenbank zurückspielen: Eine Sicherung, die nie zurückgespielt
wurde, ist nur eine Hoffnung.

### Erreichbarkeit überwachen

[deploy/ueberwachen.sh](deploy/ueberwachen.sh) meldet an
[healthchecks.io](https://healthchecks.io), ob die App erreichbar ist und ob
der Update-Dienst arbeitet. Die App antwortet unter `/gesund` ohne Anmeldung
mit `ok`, wenn sie läuft und ihre Datenbank erreicht, sonst mit 503; mehr
verrät sie dort nicht. Danach fragt auch der Healthcheck des Containers.

In healthchecks.io zwei Checks anlegen (Typ „Simple“):

| Check | Period | Grace Time |
| ----- | ------ | ---------- |
| Einsatz: erreichbar | 5 Minuten | 10 Minuten |
| Einsatz: Update-Dienst | 1 Stunde | 1 Stunde |

Dann einmal als root die beiden Ping-URLs eintragen:

```sh
sudo bash /opt/einsatz/deploy/ueberwachen.sh einrichten \
  https://hc-ping.com/<uuid-erreichbar> https://hc-ping.com/<uuid-update>
```

```sh
sudo bash /opt/einsatz/deploy/ueberwachen.sh status
```

- **Erreichbar:** cron fragt alle 5 Minuten `https://DOMAIN/gesund`, also
  durch DNS, Caddy und TLS, und meldet `ok`. Antwortet die App nicht, kommt
  der Grund ins Log des Checks, aber kein sofortiger Alarm: Ein Neustart beim
  Update dauert ein, zwei Minuten. Bleibt `ok` länger als die Grace Time aus
  (App, Datenbank, Caddy, Zertifikat oder der ganze Server weg), schlägt
  healthchecks.io an.
- **Update-Dienst:** `aktualisieren.sh` meldet nach jedem stündlichen Blick
  auf main. Ein gescheitertes Update meldet er sofort als Fehler, und der
  Check bleibt rot, bis ein Update gelingt (in der App unter „Aktualisierung“
  erneut anstoßen). Hängt ein Update oder läuft der Timer nicht mehr, bleibt
  die Meldung aus.

Der Server fragt sich selbst über seine öffentliche Adresse. Eine Sperre
zwischen Internet und Server (etwa die Hetzner-Firewall) sieht er damit
nicht; dafür bräuchte es zusätzlich einen Dienst, der `/gesund` von außen
abfragt.

### Patientenprotokoll einschalten

Erst wenn der Datenschutzbeauftragte zugestimmt hat und die externe
Sicherung läuft:

```sh
sudo bash /opt/einsatz/deploy/patientenprotokoll-einschalten.sh
```

[Das Script](deploy/patientenprotokoll-einschalten.sh) prüft, dass alle drei
Datenbank-URLs `sslmode=verify-full` haben und die CA-Datei da ist, dass
`extern-sichern.sh` eingerichtet ist, in den letzten zwei Stunden gesichert
hat und ein Rücksicherungstest bestanden ist. Dann fragt es nach der
Zustimmung, nimmt das `#` vor `PATIENT_DATABASE_URL` in der `.env` weg und
startet die App neu. Beim Start prüft die App selbst ihre Rollen und das
Schlüssel-Volume (siehe `PATIENT_DATABASE_URL`); startet sie nicht, zeigt das
Script den Grund, stellt die alte `.env` wieder her und startet ohne
Patientenprotokoll.

Ab dann braucht **jedes Konto außer Helfern einen zweiten Faktor**; wer keinen
hat, richtet ihn bei der nächsten Anmeldung ein. Helfer werden erst danach
gefragt, wenn sie fremde Patientendaten lesen wollen (Spezifikation 24). Darum nicht während eines laufenden
Einsatzes einschalten und die Nutzer vorher informieren.

### Kontosperre im Notfall aufheben

Nach 10 Fehlversuchen in 15 Minuten ist die Passwort-Anmeldung eines Kontos
für 15 Minuten gesperrt. Die Sperre gilt nicht in Browsern, in denen sich
das Konto in den letzten 90 Tagen vollständig angemeldet hat (Cookie
`__Host-einsatz_geraet`); dort zählen Fehlversuche für das Gerät, das nach
10 Fehlversuchen nicht mehr als bekannt gilt. Wer einen Nutzernamen kennt,
sperrt also nur neue Geräte aus. Normalerweise hebt ein Admin die Sperre in der
Nutzerverwaltung auf. Sind alle Admins gesperrt, geht es auf der
Kommandozeile, im Container:

```sh
docker compose -f compose.prod.yaml exec app npm run user:unlock -- <nutzername>
```

Der Befehl hebt die Sperre auf, setzt die Fehlversuche zurück und vermerkt
das im Systemprotokoll („auf der Kommandozeile aufgehoben“). Er meldet, wenn
es den Nutzer nicht gibt oder das Konto nicht gesperrt ist.

## Updates

Jedes Update führt beim Start die Migrationen aus. Von Hand:

```bash
cd /opt/einsatz && git pull
docker compose -f compose.prod.yaml build
docker compose -f compose.prod.yaml run --rm -T backup
docker compose -f compose.prod.yaml up -d --wait
```

### Updates aus dem Admin

Admins sehen unter **Aktualisierung** (Übersicht der Rahmeneinsätze), welche
Version läuft und was auf `main` neu ist, und starten das Update dort per
Knopf. Dafür braucht es den Update-Dienst auf dem Server;
`deploy/server-einrichten.sh` richtet ihn ein, auf einem schon eingerichteten
Server einmal:

```bash
sudo bash /opt/einsatz/deploy/update-dienst-einrichten.sh
cd /opt/einsatz && sudo docker compose -f compose.prod.yaml up -d --wait
```

Die App bekommt dafür keinen Zugriff auf Docker, denn damit hätte jedes
Admin-Konto praktisch root auf dem Server. Sie legt nur einen Auftrag in
`update/auftrag/` ab; ein systemd-Dienst auf dem Host
([deploy/aktualisieren.sh](deploy/aktualisieren.sh)) holt ihn ab und meldet
Stand und Protokoll in `update/status/`, das die App nur lesen kann. Der
Dienst aktualisiert nur auf den neuesten Stand von `main`, nur vorwärts und
nur ohne lokale Änderungen. Ablauf: Code holen, Image bauen (die alte Version
läuft weiter), Datenbank sichern, neu starten und warten, bis die App gesund
ist. Scheitern Bauen oder Sicherung, bleibt alles beim Alten; scheitert der
Start, kehrt er zu Code und Image der alten Version zurück. Stündlich sieht
er nach, ob es Neues gibt (`einsatz-update-pruefen.timer`). Beauftragen darf
nur ein Admin, dessen Sitzung mit zweitem Faktor entstand; jeder Auftrag steht
im Systemprotokoll, jedes Protokoll zusätzlich in
`/var/log/einsatz-update.log`. Von Hand geht dasselbe mit
`sudo /opt/einsatz/deploy/aktualisieren.sh jetzt`.

Vor einem Update die Hinweise unten lesen: Manche Updates gehören nicht in
einen laufenden Einsatz.

### Hinweise zu einzelnen Updates

- **Updates aus dem Admin (Migration `075_app_update.sql`):** Dieses Update
  noch von Hand einspielen (siehe oben), danach einmal
  `sudo bash deploy/update-dienst-einrichten.sh` und
  `docker compose -f compose.prod.yaml up -d --wait`. Ohne den Dienst zeigt die
  Seite „Aktualisierung“ nur, dass er fehlt; sonst ändert sich nichts.
- **Eigene Dienste für Migration und Sicherung (`compose.prod.yaml`):** Der
  Server bekommt `MIGRATION_DATABASE_URL`, `ADMIN_USERNAME` und
  `ADMIN_PASSWORD` nicht mehr; Migration und Seed laufen im Dienst `migrate`,
  die Sicherung im Dienst `backup` (siehe „Betrieb“). Gestartet wird wie
  bisher mit `docker compose -f compose.prod.yaml up -d --wait`. **Den Aufruf
  der Sicherung umstellen**, etwa im cron des Hosts:
  `docker compose -f compose.prod.yaml run --rm -T backup` statt
  `docker compose -f compose.prod.yaml exec -T app npm run -s backup`. Der alte
  Aufruf scheitert, weil die App das Volume `backups` und den Zugang des
  Eigentümers nicht mehr hat. Die bisherigen Sicherungen bleiben im selben
  Volume. Eine eigene Compose-Datei mit nur einem Dienst läuft unverändert
  weiter. Mit Patientenprotokoll prüft die App beim Start jetzt an der
  Datenbank, ob ihre Rollen getrennt sind (siehe `PATIENT_DATABASE_URL`).
- **Abschnitte (Migration `038_sections.sql`):** legt die Abschnitte an und
  gibt jedem Einsatz einen optionalen Abschnitt; bestehende Einsätze bleiben
  ohne Abschnitt.
- **Einsätze (Migration `037_incidents.sql`):** legt die Einsätze unter dem
  Rahmeneinsatz an und stellt die Typen der Meilensteine bestehender
  ETB-Einträge auf `rahmeneinsatz-eröffnet`/`-geschlossen` um; die Texte
  bleiben. Statuswechsel eines Fahrzeugs im Pool stehen ab jetzt nur noch im
  technischen Protokoll, nicht mehr im ETB des Rahmeneinsatzes.
- **Rahmeneinsatz (Migration `036_frame_operations.sql`):** Der bisherige
  Einsatz heißt jetzt Rahmeneinsatz. Die Migration benennt Tabellen und
  Spalten um (`operations` → `frame_operations`, `operation_id` →
  `frame_operation_id` usw.), Daten gehen nicht verloren. Alte Adressen unter
  `/operations/…` leiten dauerhaft auf `/rahmeneinsaetze/…` weiter;
  verteilte Ansichtslinks gelten unverändert. Eigene SQL-Abfragen oder
  Auswertungen direkt auf der Datenbank müssen die neuen Namen verwenden.
- **Zwei-Faktor-Anmeldung (Migration `033_login_challenges.sql`):** Das
  Update beendet alle Sitzungen von Admin und Führung, weil für sie ab jetzt
  ein zweiter Faktor Pflicht ist; bei der nächsten Anmeldung richten sie ihn
  ein. **Dieses Update nicht während eines laufenden Einsatzes einspielen.**
  Vorher `AUTH_ENCRYPTION_KEY` setzen und sichern (siehe Konfiguration), sonst
  startet die App in Produktion nicht.
- **Vorabstände der Zwei-Faktor-Anmeldung (nur Testumgebungen):** Die
  Wiederherstellungscodes liegen jetzt als HMAC, die TOTP-Geheimnisse in
  einem neuen Verschlüsselungsformat. Codes und TOTP-Einrichtungen aus einem
  Vorabstand gelten deshalb nicht mehr: dort die Zwei-Faktor-Anmeldung der
  betroffenen Konten zurücksetzen und neu einrichten. Eine Migration gibt es
  dafür bewusst nicht.

## Herkunft und Lizenz

Ursprüngliche Software: [einsatz](https://github.com/jorgenschaefer/einsatz)
von Jorgen Schaefer. Änderungen in diesem Fork: Andreas Vogt.

Copyright (C) 2026 Jorgen Schaefer
Copyright (C) 2026 Andreas Vogt (Änderungen in diesem Fork)

Dieses Programm ist freie Software: Sie können es unter den Bedingungen der GNU
Affero General Public License, Version 3 oder (nach Ihrer Wahl) jeder späteren
Version, wie von der Free Software Foundation veröffentlicht, weitergeben
und/oder verändern. Den vollständigen Text enthält [LICENSE](LICENSE).
