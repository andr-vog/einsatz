# Feature: Kartenoverlay aus Kachel-Export (Drohnen-Orthofotos)

Allgemeine Vorgaben: siehe `00-uebersicht.md`.

## Ziel

Georeferenzierte Luftbilder, z. B. aus Drohnenaufnahmen, lassen sich als aktuelle Ebene über die Lagekarte legen. Quelle ist ein Kachel-Export, wie ihn WebODM (OpenDroneMap) als ZIP („Orthophoto, Kacheln“) erzeugt. Es geht um einen Dateiimport, keine Schnittstelle zu einem Fremdsystem.

## Vor der Umsetzung

- Bestehende Overlays (KML, Lagepläne aus PDF/PNG) analysieren und das Kachel-Overlay als weitere Overlay-Art einordnen.
- Aufbau eines WebODM-Kachel-ZIPs prüfen (Verzeichnisstruktur `z/x/y.png`, XYZ- vs. TMS-Schema) und beide Varianten unterstützen.

## Anforderungen

- ZIP-Upload pro Einsatz; Entpacken serverseitig in den Upload-Bereich des Einsatzes.
- Anzeige als Leaflet-Kachelebene über der Grundkarte, ein- und ausblendbar, Transparenz einstellbar.
- Mehrere Overlays pro Einsatz mit Bezeichnung und Aufnahmezeit, damit der Lagestand erkennbar ist.
- Kartenausschnitt springt nach dem Import auf die Ausdehnung des Overlays.
- Auslieferung der Kacheln nur an berechtigte Nutzer.

## Sicherheit

- ZIP-Inhalt streng prüfen: nur Bilddateien in erwarteter Struktur, keine Pfade außerhalb des Zielordners (Zip-Slip), Begrenzung von Gesamtgröße und Dateianzahl.

## Akzeptanzkriterien

- Ein WebODM-Kachel-Export erscheint nach dem Upload lagerichtig auf der Karte.
- Manipulierte ZIP-Dateien werden abgelehnt, ohne Dateien außerhalb des Zielordners anzulegen.
- Tests für Struktur-Erkennung, Zip-Slip-Schutz und Größenlimits.
