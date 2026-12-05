# Betrieb und Härtung

Allgemeine Vorgaben: siehe `00-uebersicht.md`.

## Ziel

Der Fork läuft betriebssicher auf eigener Infrastruktur, mit klarer Trennung zwischen internem Zugang und den öffentlich freigegebenen Bereichen.

## Deployment

- `compose.prod.yaml` um einen Reverse Proxy (z. B. Caddy) mit automatischem TLS erweitern.
- Getrennte Hostnamen bzw. Routen: interne Anwendung nur im Tunnel, öffentlich nur `/h/...` und `/m/...`. Die Trennung wird im Proxy erzwungen, nicht nur in der Anwendung.
- Sicherheits-Header im Proxy: HSTS, Content-Security-Policy, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` (Kamera nur, wo für `07` nötig, Standort nur, wo nötig).
- Rate-Limiting im Proxy für die öffentlichen Bereiche zusätzlich zur Anwendung.
- Eigenes Deploy-Skript mit eigenen sops-Schlüsseln und eigener `secrets.prod.env`. Skript, Secrets und Empfänger des Originalprojekts sind entfernt.

## Netz

- Gateway-Server baut die Verbindung zur Anwendung über einen Tunnel auf (z. B. WireGuard); keine eingehenden Ports auf dem Anwendungsserver außer aus dem Tunnel.
- ELW-Router verbindet sich ebenfalls per Tunnel; die volle Anwendung ist nur darüber erreichbar.
- Beispielkonfiguration und Anleitung unter `docs/betrieb/`.

## Datensicherung

- Automatische, verschlüsselte PostgreSQL-Backups und Sicherung des Upload-Verzeichnisses, mindestens täglich, plus vor jedem Update.
- Aufbewahrung mit Rotation (z. B. 14 tägliche, 8 wöchentliche).
- Dokumentierter und getesteter Wiederherstellungsablauf.

## Überwachung

- Healthcheck-Endpunkt ohne sensible Daten.
- Strukturierte Logs ohne Tokens, Passwörter oder Personendaten.
- Benachrichtigung bei Ausfall (z. B. über einen einfachen Uptime-Monitor).

## Qualität

- CI: `npm run check`, Abhängigkeits-Scan (`npm audit --omit=dev`, umgesetzt), Dependabot für npm und Docker-Basis-Image.
- Container weiterhin als unprivilegierter Benutzer, Basis-Image regelmäßig aktualisieren.
- Vor dem ersten Realeinsatz: Code-Review der sicherheitsrelevanten Teile (`02` bis `05`) und Erprobung bei einer Übung.

## Rückfall

- Papier-ETB und Vordrucke im ELW bleiben vorhanden.
- Export des laufenden ETB als PDF jederzeit möglich, damit bei Ausfall nahtlos auf Papier weitergearbeitet werden kann. Umgesetzt: „ETB als PDF (Zwischenstand)“ im Menü der Lageansicht eines laufenden Rahmeneinsatzes (`/rahmeneinsaetze/[id]/zwischenstand`), für alle, die das ETB lesen dürfen. Das PDF entsteht bei jedem Aufruf frisch, wird nicht gespeichert, enthält das ETB des Rahmeneinsatzes und seiner Einsätze sowie die Bereitstellungsräume, aber nicht das technische Einsatzprotokoll, und nennt auf jeder Seite „Zwischenstand vom …, nicht das Archiv“.
