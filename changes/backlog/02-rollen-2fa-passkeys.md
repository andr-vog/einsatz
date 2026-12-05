# Feature: Rollenmodell, 2FA und Passkeys

Allgemeine Vorgaben: siehe `00-uebersicht.md`.

## Ziel

Angemeldete Nutzer haben klar getrennte Rechte und melden sich mit einem zweiten Faktor oder per Passkey an. Grundlage für alle folgenden Features.

## Vor der Umsetzung

- Bestehende Benutzerverwaltung, Passwortprüfung und Sitzungen analysieren und darauf aufbauen.

## Umsetzung in drei Schritten

Jeder Schritt hat einen eigenen Branch und Pull Request; jeder baut auf dem vorherigen auf.

1. Rollen und Rechte, Zuweisung von Mitarbeit, Nutzer deaktivieren statt löschen, Anmeldeereignisse im Systemprotokoll.
2. TOTP, Wiederherstellungscodes, 2FA-Pflicht und Einstellung, Admin-Reset, Kontosperre.
3. Passkeys, Anmeldung der Rolle „Einsatzleiter mobil“ per Einrichtungslink.

## Rollen

| Rolle | Rechte |
|---|---|
| Admin | Benutzer, Einstellungen, Systemprotokoll, Stammdaten, alle Einsätze mit allen Rechten der Führung |
| Führung | alle Einsätze sehen, anlegen, vorbereiten, abschließen und wieder öffnen; ETB, Lagekarte, Stärke, Traccar-Zuordnung, Ansichts- bzw. Freigabe-Links (`03`), Mitarbeit zuweisen; Stammdaten pflegen |
| Mitarbeit | ETB, Stärkemeldungen und Lagekarte nur in Einsätzen, denen sie zugewiesen ist; keine Traccar-Zuordnung, keine Ansichtslinks, kein Anlegen oder Abschließen. Das technische Einsatzprotokoll und die Traccar-Geräte der Kartenzeichen bekommt Mitarbeit nicht zu sehen (Security-Audit, Dezember 2026); das Archiv-PDF bleibt vollständig. |
| Einsatzleiter mobil | Nur Mobilansicht (`05`), nur lesend. In `02` werden nur die Rolle und ihre Anmeldung per Passkey angelegt; bis `05` sieht sie nur eine Platzhalterseite. |

- Rechte serverseitig bei jeder Aktion prüfen, nicht nur in der Oberfläche ausblenden.
- Bestehende Benutzer werden bei der Migration auf eine Rolle gesetzt: bisheriger Admin → Admin, bisheriger Nutzer → Führung (behält seine Rechte, muss beim nächsten Login 2FA einrichten, sobald Schritt 2 umgesetzt ist).
- Helfer-QR-Codes (`04`) sind zurückgestellt; Führung verwaltet vorerst nur Ansichts- bzw. Freigabe-Links.
- **Zuweisung**: Führung und Admin weisen Mitarbeit einzelnen Einsätzen zu und entziehen sie wieder; beides steht im technischen Einsatzprotokoll. Nach `13` hängt die Zuweisung am Rahmeneinsatz (bis dahin der heutige Einsatz) und gilt für ihn samt seinen Einsätzen.

## Nutzerkonten

- Nutzer werden zunächst deaktiviert und bei Bedarf reaktiviert, wie die Stammdaten: Sie stehen als Urheber im ETB und in den Protokollen.
- **Löschen (Art. 17 DSGVO, Security-Audit Dezember 2026):** Ein Admin kann ein deaktiviertes Konto löschen, nicht das eigene. Passwort, Passkeys, TOTP und Wiederherstellungscodes, Sitzungen, bekannte Geräte, Einrichtungslinks, offene Zuweisungen und die Fehlversuche unter dem Namen verschwinden. Der Nutzername bleibt als Text Urheber in ETB, technischem Einsatzprotokoll und Systemprotokoll, damit die Person dort identifizierbar bleibt; deshalb ist er danach für neue Konten gesperrt. Löschen steht im Systemprotokoll. Die Datenbank lässt ein Konto nur auf diesem Weg löschen.
- Deaktivieren beendet alle Sitzungen des Nutzers; ein deaktivierter Nutzer kann sich nicht anmelden. Deaktivieren und Reaktivieren stehen im Systemprotokoll.

## 2FA (TOTP)

- Einrichtung per QR-Code für Authenticator-Apps, Bestätigung mit einem Code vor Aktivierung.
- Pflicht für Admin und Führung; per Einstellung für alle Rollen erzwingbar. **Einstellungen** sind vorerst nur diese eine, gespeichert in der Datenbank und auf einer Admin-Seite änderbar; jede Änderung steht im Systemprotokoll.
- Das TOTP-Geheimnis wird mit `AUTH_ENCRYPTION_KEY` verschlüsselt gespeichert (AES-256-GCM, 16-Byte-Tag, Spalte und Nutzer-ID als zusätzliche authentisierte Angabe, damit es sich nicht in eine andere Zeile kopieren lässt); der Schlüssel ist in Produktion Pflicht. Geheimnisse aus Vorabständen im alten Format (nur Testumgebungen) gelten nicht mehr; dort die Zwei-Faktor-Anmeldung zurücksetzen. Geht er verloren, sind alle TOTP-Einrichtungen und Wiederherstellungscodes ungültig.
- 10 Wiederherstellungscodes, einmalig nutzbar, nur als HMAC über Nutzer und Code gespeichert, mit einem per HKDF aus `AUTH_ENCRYPTION_KEY` abgeleiteten Schlüssel. Codes aus Vorabständen (nur Testumgebungen) gelten damit nicht mehr; eine Migration ist dafür nicht vorgesehen.
- Admin kann 2FA eines Nutzers zurücksetzen, nicht die eigene; das beendet alle Sitzungen des Nutzers und steht im Systemprotokoll.
- Der Eintrag in der Authenticator-App heißt nach `TOTP_ISSUER` (Standard „Einsatz (DRK)“), mit dem Nutzernamen als Konto.
- Anmeldung mit TOTP in zwei Schritten: Nach richtigem Passwort gilt eine **Vor-Anmeldung** mit höchstens 5 Versuchen: 5 Minuten für die Code-Eingabe, 15 Minuten für die Pflicht-Einrichtung, damit Zeit bleibt, eine Authenticator-App zu installieren. Jeder Versuch ist verbucht, bevor er geprüft wird, und gleichzeitige Versuche eines Kontos laufen nacheinander, damit parallele Anfragen weder diese Grenze noch die Kontosperre umgehen. Der zweite Faktor zählt gegen dasselbe IP-Limit wie die Passwort-Anmeldung. Wo der zweite Faktor Pflicht ist, er aber fehlt, führt die Anmeldung durch die Einrichtung. Erst die vollständige Anmeldung steht im Systemprotokoll und setzt die Fehlversuche zurück.
- Ein während der Einrichtung vorgemerktes Geheimnis gehört der Vor-Anmeldung (bei der Anmeldung, verfällt mit ihr nach 15 Minuten) oder der Sitzung (auf der Kontoseite, 15 Minuten); jede neue Vor-Anmeldung beginnt mit einem neuen Geheimnis. Die Anmeldung abschließen kann nur die Vor-Anmeldung, die TOTP selbst eingerichtet hat. Ein schon eingerichtetes TOTP wird dabei nie ersetzt, und während einer Kontosperre gilt kein Code.
- Mitarbeit ohne Pflicht kann TOTP auf der Kontoseite selbst einrichten und mit gültigem Code abschalten.
- Das Update mit der Pflicht beendet die laufenden Sitzungen von Admin und Führung; es sollte nicht während eines laufenden Einsatzes eingespielt werden. Das Einschalten von „2FA für alle“ beendet keine Sitzungen.

## Passkeys (WebAuthn)

- Mehrere Passkeys pro Nutzer, benennbar und einzeln löschbar.
- Anmeldung per Passkey ersetzt Passwort plus TOTP.
- Rolle „Einsatzleiter mobil“ meldet sich ausschließlich per Passkey an. Den ersten Passkey legt sie über einen Einrichtungslink mit QR-Code an, den ein Admin erzeugt: einmalig nutzbar, 4 Stunden gültig (Audit 2, N1: vorher 24 Stunden). Ein neuer Link entfernt vorhandene Passkeys und beendet die Sitzungen; ein offener Link lässt sich widerrufen und verfällt beim Deaktivieren, Rollenwechsel, Zurücksetzen und Entfernen eines Passkeys durch den Admin. Eingelöste Links zeigt die Startseite der Admins 24 Stunden lang.
- Relying-Party-ID und Origin über Umgebungsvariablen konfigurierbar, damit Tunnel- und Gateway-Domain korrekt funktionieren.
- Eine etablierte, gepflegte WebAuthn-Bibliothek verwenden, keine Eigenimplementierung der Kryptografie.

## Sicherheit

- Rate-Limiting und vorübergehende Sperre bei Fehlversuchen (Passwort, TOTP). Zusätzlich eine Kontosperre je Nutzername: nach 10 Fehlversuchen in 15 Minuten (falsches Passwort oder falscher zweiter Faktor) ist die Passwort-Anmeldung 15 Minuten gesperrt; unbekannte Nutzernamen zählen genauso, protokolliert werden nur Sperren existierender Konten. Versuche während einer Sperre zählen weiter gegen das IP-Limit, damit eine einzelne Adresse ein Konto nicht dauerhaft gesperrt halten kann. Admins können eine Sperre vorzeitig aufheben, nicht die eigene; im Notfall (etwa wenn alle Admins gesperrt sind) hebt `npm run user:unlock -- <nutzername>` sie auf der Kommandozeile auf, ebenfalls mit Eintrag im Systemprotokoll. Die Passkey-Anmeldung bleibt während der Sperre möglich, damit niemand gezielt ausgesperrt werden kann.
- Prüfung gegen eine Liste geleakter Passwörter (`src/server/auth/common-passwords.txt.gz`, aus SecLists; Groß-/Kleinschreibung zählt nicht).
- Sitzungen und offene Vor-Anmeldungen nach Passwortwechsel, 2FA-Reset, Rollenwechsel oder Deaktivieren invalidieren.
- Sitzungs-Cookies mit `HttpOnly`, `Secure`, `SameSite=Lax` oder strenger. Das Cookie der Vor-Anmeldung heißt in Produktion `__Secure-einsatz_login` (`HttpOnly`, `Secure`, `SameSite=Strict`, nur unter `/login`, so lange wie die Vor-Anmeldung).
- Anmeldeereignisse (erfolgreich, fehlgeschlagen, gesperrt, 2FA-Reset) und Änderungen an Nutzerkonten im bestehenden **Systemprotokoll**: für technische Ereignisse ohne Einsatzbezug, nicht änderbar, getrennt vom ETB und vom technischen Einsatzprotokoll. Einsehbar nur für Admins auf einer eigenen Seite.
- IP-Adressen im Systemprotokoll nur gekürzt: IPv4 ohne letztes Oktett, IPv6 auf /48. Bei Fehlversuchen steht der Nutzername nur, wenn das Konto existiert, sonst „unbekannter Nutzername“. Stimmt das Passwort, ist das Konto aber deaktiviert, steht dort „fehlgeschlagen (Konto deaktiviert)“; die Meldung an den Nutzer bleibt allgemein.
- Anmeldeeinträge im Systemprotokoll werden nach 90 Tagen automatisch gelöscht (täglicher Aufräumlauf im Server). Die Datenbank erlaubt das Löschen nur für diese Einträge und nur nach Ablauf der Frist; alle anderen Einträge bleiben unlöschbar, Leeren bleibt gesperrt. Die Frist steht an einer Stelle (Datenbankfunktion `system_log_login_retention()`).

## Akzeptanzkriterien

- Ohne passende Rolle schlägt jeder Aufruf fehl, auch direkt über die API.
- Mitarbeit erreicht nur Einsätze, denen sie zugewiesen ist.
- Admin und Führung können sich ohne zweiten Faktor nicht anmelden.
- Anmeldung per Passkey funktioniert auf aktuellem iOS, Android und Desktop-Browsern.
- Tests für Rechteprüfung, TOTP, Wiederherstellungscodes, Sperre und Sitzungsinvalidierung.

## Offene Punkte

- ~~Schritt 3: Einsatzleiter mobil erreicht die Kontoseite nicht.~~ Geklärt: Einsatzleiter mobil hat kein bekanntes Passwort und keine Passwort-Anmeldung, braucht also kein TOTP. Weitere Passkeys legt ein neuer Einrichtungslink an; eine eigene Kontoverwaltung unter `/m` kommt mit `05`, falls nötig.
- Die Datenschutzseite muss die neuen Verarbeitungen beschreiben: Anmeldeereignisse im Systemprotokoll (Nutzername, Zeitpunkt, gekürzte IP-Adresse) und gespeicherte Passkeys.
