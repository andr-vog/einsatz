# 26 Passwort selbst zurücksetzen

**Status:** Entwurf, Fragen offen (siehe „Offene Fragen“). Andreas entscheidet.

Allgemeine Vorgaben: siehe `00-uebersicht.md`. Begriffe: siehe `UBIQUITOUS_LANGUAGE.md`. Bezug: Spezifikation 02 (Rollen, zweiter Faktor, Passkeys, Kontosperre), 11 (SMTP-Versand), 24 (Helfer, Einladung, Schritt nach oben).

## Ziel

Wer sein Passwort vergessen hat, setzt es **selbst** neu, über einen Link per E-Mail („Passwort vergessen?“ auf der Anmeldeseite). Heute geht das nur über die Führung (neue Einladung) oder den Admin (Start-Passwort). Vor allem Helfer melden sich selten an und vergessen Passwort und Nutzernamen; dafür soll niemand am Abend vor dem Dienst die Führung anrufen müssen.

## Ausgangslage

- **Eigener Wechsel** unter „Konto“ verlangt das aktuelle Passwort (`changePassword`), zählt gegen das Login-Limit, beendet alle Sitzungen.
- **Admin-Rücksetzung** (`resetPassword`) setzt ein Start-Passwort, das bei der nächsten Anmeldung ersetzt werden muss, beendet alle Sitzungen und **löscht die Passkeys** (Annahme: das Konto könnte übernommen sein).
- **Helfer:** Die Führung erzeugt eine neue **Einladung** (7 Tage, einmalig, per Mail oder Link/QR); das gilt heute als „Passwort vergessen“. E-Mail-Adresse ist bei Helfern optional (`users.email`, Migration 085), gepflegt von Admin und Führung auf der Seite „Helfer“.
- **Admin und Führung:** Die Spalte `users.email` gibt es, aber keine Oberfläche dafür. Zweiter Faktor ist Pflicht (TOTP mit Wiederherstellungscodes oder Passkey).
- **Funktionskonten** haben kein Passwort, nur einen Passkey über den Einrichtungslink.
- **Versand:** SMTP ist vorhanden (Archivversand, Einladungen), nur mit TLS. Ohne SMTP fehlt der Versand, alles andere geht.
- **Linkadresse:** Die Einladung nimmt die erste Adresse aus `WEBAUTHN_ORIGINS`, sonst den `Origin`-Kopf der Anfrage. Für eine Anfrage von außen ohne Anmeldung reicht der Kopf **nicht**: Wer ihn fälscht, bekäme Links auf seine eigene Domain verschickt.
- Schon vorhanden und wiederverwendbar: Tokens nur als SHA-256 gespeichert (Einladung, Einrichtungslink), `revokeLoginsOfUser` (Sitzungen, bekannte Geräte, offene Links), Passwortregeln mit Liste geleakter Passwörter, Kontosperre, Rate-Limiter je IP, Systemprotokoll.

## Vorschlag

### Ablauf

1. Anmeldeseite: Link **„Passwort vergessen?“** (nur sichtbar, wenn SMTP eingerichtet und die Adresse der Anwendung fest eingestellt ist; sonst Hinweis „Wende dich an die Führung“).
2. Seite `/passwort-vergessen`: ein Feld **„Nutzername oder E-Mail-Adresse“**. Die Antwort ist **immer gleich**: „Wenn ein passendes Konto eine E-Mail-Adresse hat, kommt in wenigen Minuten ein Link. Schau auch im Spam-Ordner nach.“ Keine Aussage, ob es das Konto oder die Adresse gibt.
3. Die Mail geht im Hintergrund raus (nach der Antwort), damit die Antwortzeit nichts verrät. Sie nennt den **Nutzernamen** (hilft allen, die ihn vergessen haben) und den Link `/passwort-neu/<Token>`.
4. Der Link zeigt eine Seite mit Nutzername und Feld für das neue Passwort. Erst das **Absenden** löst den Link ein, nicht das Öffnen: Virenscanner in Mailprogrammen rufen Links vorab auf.
5. Hat das Konto einen **zweiten Faktor** (TOTP oder Passkey), fragt die Seite ihn vor dem neuen Passwort ab (Code, Wiederherstellungscode oder Passkey). Wer die Mail eines anderen liest, kommt damit nicht weiter.
6. Danach geht es zur Anmeldung mit „Passwort geändert, bitte neu anmelden“. Eine zweite Mail sagt: „Dein Passwort wurde geändert. Warst du das nicht, melde dich bei der Führung.“

### Für wen

| Konto | Selbst zurücksetzen |
|---|---|
| Helfer mit Zugang und E-Mail-Adresse | ja |
| Führung, Admin mit E-Mail-Adresse | ja, zweiter Faktor wird beim Zurücksetzen verlangt |
| Helfer ohne Zugang (vorab angelegt) | nein, braucht eine Einladung |
| Funktionskonto | nein, hat kein Passwort |
| Deaktiviertes Konto, Konto ohne E-Mail-Adresse | nein (gleiche Antwort, keine Mail) |

Mehrere Konten mit derselben Adresse (etwa Führungs- und Helferkonto einer Person): je Konto eine eigene Mail mit eigenem Link.

### Der Link

- 256 Bit Zufall, gespeichert nur als SHA-256 (wie Einladung).
- **60 Minuten** gültig, **einmal**. Ein neuer Link ersetzt einen offenen.
- Ungültig, sobald das Passwort auf anderem Weg geändert wird, das Konto deaktiviert wird oder der Admin zurücksetzt (über `revokeLoginsOfUser`).
- Linkadresse **nur** aus der festen Einstellung (`WEBAUTHN_ORIGINS`, erste Adresse), nie aus Kopfzeilen der Anfrage. Ist sie nicht gesetzt, gibt es die Funktion nicht.

### Schutz gegen Missbrauch

- Je IP höchstens 5 Anfragen in 15 Minuten (eigener Limiter wie bei der Registrierung, IPv6 je /64). Darüber kommt dieselbe Antwort, nur ohne Mail.
- Je Konto höchstens 3 Mails pro Stunde, damit niemand ein Postfach zuschüttet.
- Falscher zweiter Faktor auf der Link-Seite zählt für die **Kontosperre** wie bei der Anmeldung.
- Kein Captcha (keine fremden Dienste).

### Was das Zurücksetzen bewirkt

- Neues Passwort nach den bestehenden Regeln, kein „muss bei nächster Anmeldung ändern“.
- Alle Sitzungen enden, bekannte Geräte und offene Links (Einladung, Einrichtungslink, Rücksetzlink) verfallen.
- Eine laufende **Kontosperre** wird aufgehoben.
- **Passkeys und TOTP bleiben.** Anders als bei der Admin-Rücksetzung: Hier handelt die Person selbst und hat ihren zweiten Faktor gerade bewiesen.
- **Patientendaten:** keine Änderung. Eine neue Sitzung braucht für Mitlesen, UHS-Leitung usw. weiter den Schritt nach oben.

### E-Mail-Adresse pflegen

- Helfer: wie heute auf der Seite „Helfer“ (Admin, Führung).
- Admin und Führung: neues Feld unter „Nutzer“ (Admin).
- **Selbst unter „Konto“**: ändern mit aktuellem Passwort; die neue Adresse gilt erst, wenn der Bestätigungslink an sie geklickt ist (24 Stunden). Die alte Adresse bekommt einen Hinweis. Ohne Bestätigung gingen Rücksetzlinks bei einem Tippfehler ins Leere oder an Fremde.
- Adressen, die Admin oder Führung eintragen, gelten ohne Bestätigung (sie kennen die Person).

### Protokoll

Systemprotokoll, ohne die Eingabe aus dem Formular und ohne Token:
- „Passwort-Link für „STMVicoVogelgesang“ verschickt“
- „Passwort-Link für „…“ nicht verschickt: zu viele Anfragen“
- „Passwort von „…“ per E-Mail-Link zurückgesetzt“
- „E-Mail-Adresse von „…“ geändert“ (selbst oder durch wen)

Anfragen ohne passendes Konto werden nur gezählt (Rate-Limit), nicht protokolliert.

### Datenschutz

Die Datenschutzerklärung nennt die E-Mail-Adresse heute für Helfer. Neu: für alle persönlichen Konten, Zweck Einladung, Passwort zurücksetzen und Hinweis bei Änderungen; freiwillig; ohne Adresse geht der Weg über Führung oder Admin. Rücksetzlinks werden nach Ablauf gelöscht (nächtliches Aufräumen wie bei Sitzungen).

### Mailtext (Vorschlag)

```
Betreff: Passwort zurücksetzen – Einsatz-Anwendung

Hallo Vico,

für dein Konto wurde ein neues Passwort angefordert. Über diesen Link
setzt du es:

https://einsatz.example.org/passwort-neu/…

Dein Nutzername: STMVicoVogelgesang
Der Link gilt einmal und 60 Minuten lang.

Wenn du das nicht warst, kannst du diese Nachricht ignorieren.
Dein Passwort bleibt dann unverändert.
```

## Offene Fragen

| # | Frage | Empfehlung | Alternative |
|---|---|---|---|
| 1 | Für wen? | **Helfer, Führung und Admin**, jeweils nur mit E-Mail-Adresse. | Nur Helfer; Admin und Führung weiter über den Admin. |
| 2 | Zweiten Faktor beim Zurücksetzen verlangen, wo eingerichtet? | **Ja.** Dann reicht ein fremdes Postfach nicht, und Admin/Führung können es sicher nutzen. | Nein, nur bei der nächsten Anmeldung (Angreifer mit Postfach kann das Passwort ändern, aber nicht hinein). |
| 3 | Was gibt man ein? | **Nutzername oder E-Mail-Adresse** in einem Feld. | Nur E-Mail-Adresse. |
| 4 | Wie lange gilt der Link? | **60 Minuten.** | 30 Minuten oder 24 Stunden. |
| 5 | Passkeys beim Zurücksetzen? | **Bleiben** (die Person hat ihren zweiten Faktor bewiesen). | Löschen wie bei der Admin-Rücksetzung. |
| 6 | Wer pflegt die E-Mail-Adresse? | **Admin/Führung und die Person selbst** unter „Konto“, mit Bestätigungslink an die neue Adresse. | Nur Admin und Führung (einfacher, kein Bestätigungslink). |
| 7 | Hinweis-Mail „Passwort geändert“? | **Ja, nach jeder Passwortänderung** (selbst zurückgesetzt, unter „Konto“ geändert, vom Admin zurückgesetzt). | Nur nach dem Zurücksetzen per Link. |
| 8 | Nach dem Zurücksetzen | **Zur Anmeldung** (der Passwortmanager speichert das neue Passwort dabei). | Direkt angemeldet. |
| 9 | Admin ohne Passwort **und** ohne zweiten Faktor | Unverändert: zweiter Admin setzt zurück. Das spricht für den geplanten zweiten Admin. | Zusätzlich ein Kommandozeilen-Befehl auf dem Server (`npm run user:reset-password`), wie `user:unlock`. |

## Umsetzung

Eine Etappe, ein PR.

- **Migration 094:** Tabelle `mail_links` (token_hash, user_id, Art `passwort` oder `adresse`, neue Adresse bei `adresse`, created_at, expires_at, used_at), Index je Konto und Art. Bei Entscheidung 6 „nur Admin/Führung“ entfällt die Art `adresse`.
- Server: `src/server/auth/password-reset.ts` (anfordern, prüfen, einlösen, Mailtexte), Limiter in `rate-limit-instance.ts`, `revokeLoginsOfUser` löscht offene Rücksetzlinks, Aufräumen abgelaufener Links.
- Seiten: `/passwort-vergessen`, `/passwort-neu/[token]`, Link auf `/login`; E-Mail-Feld unter „Nutzer“ und „Konto“ (je nach Entscheidung 6), `/email-bestaetigen/[token]`.
- Datenschutzerklärung, README (Voraussetzung SMTP und `WEBAUTHN_ORIGINS`), `UBIQUITOUS_LANGUAGE.md` („Rücksetzlink“).
- Tests: gleiche Antwort mit und ohne Konto, keine Mail für Funktionskonto/deaktiviert/ohne Zugang, Ablauf, Einmaligkeit, neuer Link ersetzt alten, Link verfällt bei Passwortwechsel, Öffnen löst nicht ein, zweiter Faktor verlangt und Fehlversuche gezählt, Limits je IP und Konto, Linkadresse nur aus der Einstellung, Sitzungen enden, Passkeys bleiben, Kontosperre aufgehoben, Protokolleinträge ohne Token.

## Prüfung im Betrieb

- Am Handy „Passwort vergessen?“ mit Nutzername, Mail kommt, Link setzt das Passwort, alte Sitzung am PC ist abgemeldet.
- Dieselbe Anfrage mit einem erfundenen Namen sieht genauso aus und verschickt nichts.
- Führungskonto: Link verlangt den Code aus der Authenticator-App, ohne ihn geht es nicht weiter.
