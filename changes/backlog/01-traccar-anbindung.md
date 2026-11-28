# Feature: Traccar-Anbindung

Allgemeine Vorgaben: siehe `00-uebersicht.md`.

## Ziel

Positionen von Fahrzeugen und GPS-Sendern kommen aus dem eigenen Traccar-Server statt über den Geräte-Link vom Handy. Kartensymbole werden einem Traccar-Gerät zugeordnet und bewegen sich live auf der Lagekarte.

## Vor der Umsetzung

- Den bestehenden Geräte-Link (Live-Ortung pro Kartensymbol) analysieren: wie Positionen gespeichert, verteilt (SSE) und angezeigt werden. Die Traccar-Anbindung soll denselben Weg in die Karte nutzen.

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
- Optional: Standard-Zuordnung Gerät ↔ Fahrzeug, damit ein Fahrzeug in jedem neuen Einsatz automatisch richtig verknüpft ist (Grundlage für `06`).

### Geräte-Link
- Der bisherige Geräte-Link bleibt technisch erhalten, ist aber pro Einsatz abschaltbar und standardmäßig aus.

### Technisches Einsatzprotokoll
- Zuordnen und Lösen eines Traccar-Geräts sowie Ein- und Ausschalten der Gerätelinks werden im technischen Einsatzprotokoll festgehalten, nicht im ETB. Abbrüche der Traccar-Verbindung nicht.
- Das Protokoll gehört zum Umfang dieses Features: pro Einsatz einsehbar, nicht änderbar.

## Sicherheit

- Zugangsdaten nur serverseitig; der Browser spricht nie direkt mit Traccar.
- Traccar-Zugang mit einem eigenen Benutzer, der nur Lesezugriff auf die benötigten Geräte hat.

## Akzeptanzkriterien

- Ein zugeordnetes Kartensymbol bewegt sich bei neuer Traccar-Position ohne Neuladen für alle Betrachter.
- Abbruch und Wiederherstellung der Traccar-Verbindung werden ohne Neustart überstanden.
- Ohne Traccar-Konfiguration startet und läuft die Anwendung wie bisher.
- Tests für Zuordnung, Veraltungs-Kennzeichnung und das Verhalten ohne Konfiguration (Traccar gemockt).
