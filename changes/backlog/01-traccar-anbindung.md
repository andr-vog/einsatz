# Feature: Traccar-Anbindung

Allgemeine Vorgaben: siehe `00-uebersicht.md`.

## Ziel

Positionen von Fahrzeugen und GPS-Sendern kommen aus dem eigenen Traccar-Server; Handys melden bei Bedarf über die Traccar-Client-App. Kartensymbole werden einem Traccar-Gerät zugeordnet und bewegen sich live auf der Lagekarte.

## Vor der Umsetzung

- Die bisherige Live-Ortung pro Kartensymbol analysieren: wie Positionen gespeichert, verteilt (SSE) und angezeigt werden. Die Traccar-Anbindung soll denselben Weg in die Karte nutzen.

## Anforderungen

### Konfiguration
- Traccar-URL und Zugangsdaten über Umgebungsvariablen (z. B. `TRACCAR_URL`, `TRACCAR_TOKEN` bzw. Benutzer/Passwort), in `README.md` dokumentiert.
- Ohne Konfiguration läuft die Anwendung unverändert weiter; die Traccar-Funktionen sind dann ausgeblendet.

### Positionsabruf
- Positionen über die Traccar-WebSocket-Schnittstelle empfangen; bei Verbindungsabbruch automatisch neu verbinden mit Backoff. Fallback: periodischer Abruf über die REST-API.
- Nur Positionen von Geräten verarbeiten, die mindestens einem Kartensymbol eines laufenden Einsatzes zugeordnet sind.
- Veraltete Positionen kennzeichnen (z. B. älter als 5 Minuten: Symbol ausgegraut, Zeitstempel sichtbar).

### Zuordnung
- Liste der Traccar-Geräte (Name, ID, letzter Kontakt) in der Anwendung anzeigen.
- Pro Kartensymbol ein Traccar-Gerät auswählen oder die Zuordnung lösen.
- Standard-Zuordnung Gerät ↔ Fahrzeug: umgesetzt in den Stammdaten (Fahrzeugliste); die Übernahme in Einsätze beschreibt `12`.

### Geräte-Link
- Entfallen: Der Geräte-Link (Ortung per Link und Browser-Standort) ist ausgebaut, Ortung läuft ausschließlich über Traccar.

### Technisches Einsatzprotokoll
- Zuordnen und Lösen eines Traccar-Geräts werden im technischen Einsatzprotokoll festgehalten, nicht im ETB. Abbrüche der Traccar-Verbindung und einzelne Positionsmeldungen nicht.
- Das Protokoll gehört zum Umfang dieses Features: pro Einsatz einsehbar, nicht änderbar.

## Sicherheit

- Zugangsdaten nur serverseitig; der Browser spricht nie direkt mit Traccar.
- Traccar-Zugang mit einem eigenen Benutzer, der nur Lesezugriff auf die benötigten Geräte hat.

## Akzeptanzkriterien

- Ein zugeordnetes Kartensymbol bewegt sich bei neuer Traccar-Position ohne Neuladen für alle Betrachter.
- Abbruch und Wiederherstellung der Traccar-Verbindung werden ohne Neustart überstanden.
- Ohne Traccar-Konfiguration startet und läuft die Anwendung wie bisher.
- Tests für Zuordnung, Veraltungs-Kennzeichnung und das Verhalten ohne Konfiguration (Traccar gemockt).
