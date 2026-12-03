# Feature: Freigabe-Links mit Ablauf und Widerruf

Allgemeine Vorgaben: siehe `00-uebersicht.md`.

## Stand

Umgesetzt am 03.12.2026 (Migration 053): Gültigkeit 4 Stunden bis 7 Tage, Token nur als SHA-256, Widerrufen statt Löschen, Urheber und technisches Protokoll. Bestehende Links behielten ihre URL und galten ab der Migration noch 7 Tage. `Cache-Control` liefert Next.js für die dynamischen Seiten selbst (`no-store` im Produktivbetrieb).

## Ziel

Die bestehenden Nur-Lese-Links zur Lagekarte bekommen Ablaufzeit, Widerruf und Nachvollziehbarkeit.

## Anforderungen

- Pro Link: Bezeichnung (z. B. „Leitstelle“), Ablaufzeitpunkt (Standard: Einsatzende, maximal 7 Tage), erstellt von, erstellt am.
- Liste aller Links pro Einsatz mit Status und Aktion „Widerrufen“.
- Abgelaufene oder widerrufene Links zeigen eine neutrale Meldung, keine Einsatzdaten.
- Mit Einsatzabschluss werden alle Links des Einsatzes ungültig.
- Bestehende Links werden bei der Migration mit Ablauf zum Einsatzende versehen.
- Erzeugen und Widerrufen eines Links wird im technischen Einsatzprotokoll festgehalten, nicht im ETB.

## Sicherheit

- Tokens kryptografisch zufällig, mindestens 128 Bit, nur gehasht gespeichert.
- Ablauf und Widerruf bei jedem Request und für offene Live-Verbindungen prüfen.
- Antworten mit `Cache-Control: no-store`.

## Akzeptanzkriterien

- Widerruf wirkt sofort, auch für bereits geöffnete Ansichten.
- Tests für Ablauf, Widerruf, Einsatzabschluss und Migration bestehender Links.
