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
| Mitarbeit | ETB, Stärkemeldungen und Lagekarte nur in Einsätzen, denen sie zugewiesen ist; keine Traccar-Zuordnung, keine Ansichtslinks, kein Anlegen oder Abschließen |
| Einsatzleiter mobil | Nur Mobilansicht (`05`), nur lesend. In `02` werden nur die Rolle und ihre Anmeldung per Passkey angelegt; bis `05` sieht sie nur eine Platzhalterseite. |

- Rechte serverseitig bei jeder Aktion prüfen, nicht nur in der Oberfläche ausblenden.
- Bestehende Benutzer werden bei der Migration auf eine Rolle gesetzt: bisheriger Admin → Admin, bisheriger Nutzer → Führung (behält seine Rechte, muss beim nächsten Login 2FA einrichten, sobald Schritt 2 umgesetzt ist).
- Helfer-QR-Codes (`04`) sind zurückgestellt; Führung verwaltet vorerst nur Ansichts- bzw. Freigabe-Links.
- **Zuweisung**: Führung und Admin weisen Mitarbeit einzelnen Einsätzen zu und entziehen sie wieder; beides steht im technischen Einsatzprotokoll. Nach `13` hängt die Zuweisung am Rahmeneinsatz (bis dahin der heutige Einsatz) und gilt für ihn samt seinen Einsätzen.

## Nutzerkonten

- Nutzer werden nicht gelöscht, sondern deaktiviert und bei Bedarf reaktiviert, wie die Stammdaten: Sie stehen als Urheber im ETB und in den Protokollen. Die Datenbank sperrt das Löschen.
- Deaktivieren beendet alle Sitzungen des Nutzers; ein deaktivierter Nutzer kann sich nicht anmelden. Deaktivieren und Reaktivieren stehen im Systemprotokoll.

## 2FA (TOTP)

- Einrichtung per QR-Code für Authenticator-Apps, Bestätigung mit einem Code vor Aktivierung.
- Pflicht für Admin und Führung; per Einstellung für alle Rollen erzwingbar. **Einstellungen** sind vorerst nur diese eine, gespeichert in der Datenbank und auf einer Admin-Seite änderbar; jede Änderung steht im Systemprotokoll.
- Das TOTP-Geheimnis wird mit `AUTH_ENCRYPTION_KEY` verschlüsselt gespeichert; der Schlüssel ist in Produktion Pflicht. Geht er verloren, sind alle TOTP-Einrichtungen ungültig.
- 10 Wiederherstellungscodes, einmalig nutzbar, nur gehasht gespeichert.
- Admin kann 2FA eines Nutzers zurücksetzen; das steht im Systemprotokoll.

## Passkeys (WebAuthn)

- Mehrere Passkeys pro Nutzer, benennbar und einzeln löschbar.
- Anmeldung per Passkey ersetzt Passwort plus TOTP.
- Rolle „Einsatzleiter mobil“ meldet sich ausschließlich per Passkey an. Den ersten Passkey legt sie über einen Einrichtungslink mit QR-Code an, den ein Admin erzeugt: einmalig nutzbar, 24 Stunden gültig.
- Relying-Party-ID und Origin über Umgebungsvariablen konfigurierbar, damit Tunnel- und Gateway-Domain korrekt funktionieren.
- Eine etablierte, gepflegte WebAuthn-Bibliothek verwenden, keine Eigenimplementierung der Kryptografie.

## Sicherheit

- Rate-Limiting und vorübergehende Sperre bei Fehlversuchen (Passwort, TOTP). Zusätzlich eine Kontosperre je Nutzername: nach 10 Fehlversuchen in 15 Minuten ist die Passwort-Anmeldung 15 Minuten gesperrt. Die Passkey-Anmeldung bleibt während der Sperre möglich, damit niemand gezielt ausgesperrt werden kann.
- Prüfung gegen eine Liste häufiger Passwörter.
- Sitzungen nach Passwortwechsel, 2FA-Reset, Rollenwechsel oder Deaktivieren invalidieren.
- Sitzungs-Cookies mit `HttpOnly`, `Secure`, `SameSite=Lax` oder strenger.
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

- Die Datenschutzseite muss die neuen Verarbeitungen beschreiben: Anmeldeereignisse im Systemprotokoll (Nutzername, Zeitpunkt, gekürzte IP-Adresse) und gespeicherte Passkeys.
