# Feature: Fotos im ETB

Allgemeine Vorgaben: siehe `00-uebersicht.md`.

## Ziel

An ETB-Einträge können Fotos angehängt werden, z. B. Lagebilder, Drohnenaufnahmen oder abfotografierte Meldezettel.

## Vor der Umsetzung

- Den bestehenden Upload-Mechanismus (`UPLOADS_DIR`, Lagepläne aus PDF/PNG) analysieren und wiederverwenden.

## Anforderungen

- Ein oder mehrere Fotos pro ETB-Eintrag, direkt beim Erstellen oder nachträglich.
- Auf dem Handy direkt aus der Kamera aufnehmbar.
- Vorschaubilder im ETB, Vollbild per Klick.
- Fotos sind Teil des Eintrags: nachträgliches Entfernen nur über die bestehende Korrektur-/Storno-Logik, das Original bleibt nachvollziehbar.
- Optional: Foto mit Aufnahmeort (aus EXIF oder Gerät) als Symbol auf der Lagekarte anzeigen.
- Export des ETB (falls vorhanden) enthält die Fotos oder Verweise darauf.

## Sicherheit und Datenschutz

- Nur Bildformate (JPEG, PNG, HEIC/WebP), Prüfung des tatsächlichen Dateityps, nicht nur der Endung.
- Größenbegrenzung pro Datei, serverseitig verkleinerte Vorschau.
- EXIF-Daten außer Aufnahmezeit und -ort beim Speichern entfernen.
- Auslieferung nur an berechtigte Nutzer, nicht über öffentlich erratbare URLs.

## Akzeptanzkriterien

- Foto per Handy-Kamera aufnehmen und an einen ETB-Eintrag hängen funktioniert in einem Schritt.
- Ein Foto ist ohne Berechtigung für den Einsatz nicht abrufbar.
- Tests für Dateityp-Prüfung, Größenlimit, Berechtigung und EXIF-Bereinigung.
