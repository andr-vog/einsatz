# Feature: Rollenmodell, 2FA und Passkeys

Allgemeine Vorgaben: siehe `00-uebersicht.md`.

## Ziel

Angemeldete Nutzer haben klar getrennte Rechte und melden sich mit einem zweiten Faktor oder per Passkey an. Grundlage für alle folgenden Features.

## Vor der Umsetzung

- Bestehende Benutzerverwaltung, Passwortprüfung und Sitzungen analysieren und darauf aufbauen.

## Rollen

| Rolle | Rechte |
|---|---|
| Admin | Benutzer, Einstellungen, alle Einsätze |
| Führung | Einsätze anlegen und vorbereiten, ETB, Lagekarte, Kräfte, Freigaben und QR-Codes verwalten |
| Mitarbeit | ETB-Einträge und Lagekarte im zugewiesenen Einsatz bearbeiten |
| Einsatzleiter mobil | Nur Mobilansicht (`05`), nur lesend |

- Rechte serverseitig bei jeder Aktion prüfen, nicht nur in der Oberfläche ausblenden.
- Bestehende Benutzer werden bei der Migration auf eine sinnvolle Rolle gesetzt (bisheriger Admin → Admin).

## 2FA (TOTP)

- Einrichtung per QR-Code für Authenticator-Apps, Bestätigung mit einem Code vor Aktivierung.
- Pflicht für Admin und Führung; per Einstellung für alle Rollen erzwingbar.
- 10 Wiederherstellungscodes, einmalig nutzbar, nur gehasht gespeichert.
- Admin kann 2FA eines Nutzers zurücksetzen; das wird protokolliert.

## Passkeys (WebAuthn)

- Mehrere Passkeys pro Nutzer, benennbar und einzeln löschbar.
- Anmeldung per Passkey ersetzt Passwort plus TOTP.
- Rolle „Einsatzleiter mobil“ meldet sich ausschließlich per Passkey an.
- Relying-Party-ID und Origin über Umgebungsvariablen konfigurierbar, damit Tunnel- und Gateway-Domain korrekt funktionieren.
- Eine etablierte, gepflegte WebAuthn-Bibliothek verwenden, keine Eigenimplementierung der Kryptografie.

## Sicherheit

- Rate-Limiting und vorübergehende Sperre bei Fehlversuchen (Passwort, TOTP).
- Prüfung gegen eine Liste häufiger Passwörter.
- Sitzungen nach Passwortwechsel, 2FA-Reset oder Rollenwechsel invalidieren.
- Sitzungs-Cookies mit `HttpOnly`, `Secure`, `SameSite=Lax` oder strenger.
- Anmeldeereignisse (erfolgreich, fehlgeschlagen, 2FA-Reset) im Systemprotokoll: für technische Ereignisse ohne Einsatzbezug, nicht änderbar, getrennt vom ETB und vom technischen Einsatzprotokoll.

## Akzeptanzkriterien

- Ohne passende Rolle schlägt jeder Aufruf fehl, auch direkt über die API.
- Admin und Führung können sich ohne zweiten Faktor nicht anmelden.
- Anmeldung per Passkey funktioniert auf aktuellem iOS, Android und Desktop-Browsern.
- Tests für Rechteprüfung, TOTP, Wiederherstellungscodes, Sperre und Sitzungsinvalidierung.
