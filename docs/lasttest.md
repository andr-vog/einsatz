# Lasttest gegen eine Kopie des Servers

Spezifikation 27, PR 7. Der Lasttest prüft, ob der Server einen großen Dienst
trägt: 20 Lageansichten gleichzeitig, 100 Einsätze, 1.000 ETB-Einträge und auf
Wunsch Ortungen alle 10 s. Gemessen wird:

- wie lange die Server-Actions dauern,
- wie schnell ein neuer Eintrag in allen Lageansichten steht,
- wie oft und wie lange die Lageansichten neu laden.

Danach entscheiden wir, ob die Lageansicht gezielter aktualisieren muss.

Der Test läuft **nie gegen den Produktivserver**, sondern gegen eine
kurzlebige Kopie (Entscheidung 4). Diese Kopie wird danach gelöscht.

Rechner:
- **Browser**: Hetzner-Konsole, DNS
- **einsatz-lasttest**: die Kopie
- **hom-one**: von hier aus läuft der Test, mit Checkout des Repos und Node 24

## 1. Kopie anlegen

**Browser**, Hetzner Cloud Console:

1. einsatz-1 → Snapshots → „Snapshot erstellen“, Name `vor-lasttest`.
2. „Server hinzufügen“ → Image: Snapshot `vor-lasttest`, gleicher Typ und Standort wie einsatz-1, Name `einsatz-lasttest`, dieselbe Firewall. Backups **aus**.
3. Die IPv4 der Kopie notieren.

**Browser**, beim DNS-Anbieter: Einen A-Eintrag `lasttest.drklb-eenord.de` auf die IPv4 der Kopie anlegen.

## 2. Auf die Kopie kommen

SSH geht nur über WireGuard. Die Kopie hat dieselben WireGuard-Schlüssel wie
einsatz-1.

1. In der WireGuard-App den Tunnel zu einsatz-1 duplizieren und im Duplikat
   nur den Endpoint auf die IPv4 der Kopie ändern.
2. Den Tunnel zu einsatz-1 trennen und das Duplikat verbinden.

Danach landet SSH (Termius wie gewohnt) auf der Kopie. Zur Sicherheit
zuerst prüfen, dass es die Kopie ist.

**einsatz-lasttest**:

```
hostname
```

Erwartet: `einsatz-lasttest`. Bei `einsatz-1` sofort trennen.

## 3. Kopie abkoppeln

Die Kopie darf nichts nach außen tun: keine Sicherung in die Storage Box,
keine Meldungen an healthchecks und keine Updates.

**einsatz-lasttest**:

```
sudo rm -f /etc/cron.d/einsatz-sicherung /etc/cron.d/einsatz-extern-sichern /etc/cron.d/einsatz-ueberwachung
```

```
sudo systemctl disable --now einsatz-update-pruefen.timer einsatz-update.path
```

Traccar bleibt nur dann an, wenn Ortungen mitgetestet werden **und** in
Traccar keine Benachrichtigungen (E-Mail, Push) eingerichtet sind. Sonst
Traccar abschalten:

```
cd /opt/traccar && sudo docker compose down
```

## 4. Kopie auf die neue Adresse umstellen

**einsatz-lasttest**:

```
sudo sed -i 's/^DOMAIN=.*/DOMAIN=lasttest.drklb-eenord.de/' /opt/infra/.env
```

```
sudo sed -i -e 's/^WEBAUTHN_RP_ID=.*/WEBAUTHN_RP_ID=lasttest.drklb-eenord.de/' -e 's/^WEBAUTHN_ORIGINS=.*/WEBAUTHN_ORIGINS=/' /opt/einsatz/.env
```

```
sudo mv /opt/infra/sites/traccar.caddy /opt/infra/sites/traccar.caddy.aus
```

```
cd /opt/infra && sudo docker compose up -d --force-recreate caddy
```

```
cd /opt/einsatz && sudo docker compose -f compose.prod.yaml up -d --force-recreate --wait
```

**Browser**: Öffne `https://lasttest.drklb-eenord.de` und melde dich mit
deinem Konto an. Passkeys gehen auf der Kopie nicht, Passwort und TOTP
schon.

## 5. Konten für den Test

Jede Lageansicht hält eine Live-Verbindung, und der Server erlaubt zehn je
Konto. Für 20 Lageansichten braucht es deshalb **drei Konten**. Das erste
Konto schreibt und braucht das Recht, Rahmeneinsätze anzulegen.

**Browser**, auf der Kopie unter Datenversorgung → Nutzer: Lege zwei
Führungskonten `lasttest2` und `lasttest3` mit demselben Passwort wie dein
eigenes Konto an (nur auf der Kopie). Melde dich mit jedem einmal an und
richte TOTP ein.

Optional, für Ortungen: Lege die Übung „Lasttest“ von Hand an, setze die
Fahrzeuge mit Traccar-Gerät ein und notiere die Adresse der Lageansicht
(`…/rahmeneinsaetze/<ID>`). Ohne das legt der Test die Übung selbst an.

## 6. Test laufen lassen

**hom-one**, im Checkout des Repos (einmalig Chromium holen):

```
cd ~/einsatz && git pull && npm ci
```

```
npx playwright install chromium
```

Während des Laufs in einem zweiten Termius-Fenster die Last beobachten.

**einsatz-lasttest**:

```
sudo docker stats
```

Dann den Test starten.

**hom-one**:

```
LT_BASE_URL=https://lasttest.drklb-eenord.de LT_USERS=DEIN_KONTO,lasttest2,lasttest3 npm run lasttest
```

Der Test fragt nach dem Passwort und nach je einem TOTP-Code pro Konto.
Danach läuft er etwa 15 Minuten.

Mit Ortungen (Geräte-Kennungen aus Traccar, kommagetrennt; die Ortungen
gehen an Traccar auf der Kopie):

```
LT_BASE_URL=https://lasttest.drklb-eenord.de LT_USERS=DEIN_KONTO,lasttest2,lasttest3 LT_RAHMENEINSATZ=ID_DER_UEBUNG LT_OSMAND_URL=https://lasttest-traccar.drklb-eenord.de LT_DEVICES=KENNUNG1,KENNUNG2 npm run lasttest
```

Dafür muss vorher `traccar.caddy.aus` wieder `traccar.caddy` heißen, mit
`lasttest-traccar.drklb-eenord.de` statt `traccar.drklb-eenord.de` darin und
einem eigenen DNS-Eintrag.

Mit **mehreren schreibenden Arbeitsplätzen** (drittes Review: wichtiger als
mehr Zuschauer). Jedes der ersten `LT_WRITERS` Konten schreibt gleichzeitig
`LT_ENTRIES` Einträge ins selbe ETB; das entspricht Szenario 1 der
Abnahmeübung (drei Plätze, je 100 Einträge):

```
LT_BASE_URL=https://lasttest.drklb-eenord.de LT_USERS=DEIN_KONTO,lasttest2,lasttest3 LT_WRITERS=3 LT_ENTRIES=100 npm run lasttest
```

Weitere Stellschrauben (Umgebungsvariablen): `LT_VIEWERS` (20),
`LT_WRITERS` (1, höchstens so viele wie Konten), `LT_INCIDENTS` (100),
`LT_ENTRIES` (1000, je schreibendem Arbeitsplatz), `LT_ENTRY_INTERVAL_MS`
(500), `LT_POSITION_INTERVAL_MS` (10000).

Am Ende steht der Bericht im Terminal, die Einzelwerte in
`lasttest-<Zeit>.json`. Den Bericht und die höchsten CPU-Werte aus
`docker stats` bitte in den Thread kopieren.

## 7. Aufräumen

**Browser**, Hetzner Cloud Console: Server `einsatz-lasttest` löschen,
Snapshot `vor-lasttest` löschen. Beim DNS-Anbieter `lasttest.drklb-eenord.de`
(und ggf. `lasttest-traccar…`) löschen. In der WireGuard-App das Duplikat
löschen und den Tunnel zu einsatz-1 wieder verbinden.

## Was die Zahlen bedeuten

| Zeile | gut | dann handeln |
|---|---|---|
| ETB-Eintrag (Action) p95 | unter 1 s | über 2 s |
| ETB-Eintrag live sichtbar p95 | unter 3 s | über 5 s |
| Neuladen der Lageansicht p95 | unter 1 s | über 2 s |
| CPU der App (`docker stats`) | meist unter 100 % | dauerhaft am Limit |
| Fehlende Einträge am Ende | 0 | mehr als 0 |
| Doppelte Einträge am Ende | 0 | mehr als 0 |

Liegt etwas in der rechten Spalte, folgt die gezielte Teilaktualisierung
(nur das ETB bzw. nur die Karte neu laden statt der ganzen Lageansicht).
