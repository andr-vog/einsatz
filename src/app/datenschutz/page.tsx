import {
  Anchor,
  Container,
  List,
  ListItem,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Datenschutzerklärung – Lageführung",
};

export default function DatenschutzPage() {
  return (
    <Container size="sm" py="lg">
      <Stack gap="lg">
        <Title order={1}>Datenschutzerklärung</Title>
        <Text>
          Diese Datenschutzerklärung informiert über die Verarbeitung
          personenbezogener Daten bei der Nutzung der Anwendung „Lageführung"
          (nachfolgend „die Anwendung"), mit der der DRK-Kreisverband
          Ludwigsburg e.V. und seine Einsatzeinheiten Einsätze im Sanitätsdienst
          und Katastrophenschutz führen und dokumentieren.
        </Text>
        <Text fw={500}>
          Grundsatz: Die Lageführung (Einsatztagebuch, Lagekarte, Fahrzeuge) ist
          für taktische, lagebezogene Angaben bestimmt; personenbezogene Daten
          Dritter sollen dort nicht eingegeben werden. Gesundheitsdaten von
          Patienten werden ausschließlich im Patientenprotokoll verarbeitet,
          getrennt und verschlüsselt gespeichert (Abschnitt 14). Im Übrigen
          verarbeitet die Anwendung im Wesentlichen Daten der angemeldeten
          Nutzenden selbst (Anmeldedaten, Protokoll- und Urheberangaben), die
          nachfolgend beschrieben sind.
        </Text>

        <Stack gap="xs">
          <Title order={2} size="h4">
            1. Verantwortlicher
          </Title>
          <Text>
            Verantwortlicher im Sinne der Datenschutz-Grundverordnung (DSGVO)
            ist:
          </Text>
          <Text>
            DRK-Kreisverband Ludwigsburg e.V.
            <br />
            Monreposstr. 53
            <br />
            71634 Ludwigsburg
            <br />
            Telefon: 07141 121-0
            <br />
            E-Mail:{" "}
            <Anchor href="mailto:info@drk-ludwigsburg.de">
              info@drk-ludwigsburg.de
            </Anchor>
          </Text>
          <Text>
            Datenschutzbeauftragter des Kreisverbands ist die Lukmann Consulting
            GmbH, Packerstraße 131a, 8561 Söding, Österreich, Telefon +43 660 60
            888 01, E-Mail:{" "}
            <Anchor href="mailto:service@dsgvoschutzteam.com">
              service@dsgvoschutzteam.com
            </Anchor>
            . Weitere Angaben finden Sie im{" "}
            <Anchor href="/impressum">Impressum</Anchor>.
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            2. Ihre Rechte
          </Title>
          <Text>
            Sie haben im Rahmen der gesetzlichen Vorgaben jederzeit das Recht
            auf:
          </Text>
          <List spacing="xs">
            <ListItem>Auskunft über Ihre Daten (Art. 15 DSGVO)</ListItem>
            <ListItem>Berichtigung unrichtiger Daten (Art. 16 DSGVO)</ListItem>
            <ListItem>Löschung (Art. 17 DSGVO)</ListItem>
            <ListItem>Einschränkung der Verarbeitung (Art. 18 DSGVO)</ListItem>
            <ListItem>Datenübertragbarkeit (Art. 20 DSGVO)</ListItem>
            <ListItem>
              Widerspruch gegen die Verarbeitung (Art. 21 DSGVO)
            </ListItem>
          </List>
          <Text>
            Zudem haben Sie das Recht, sich bei einer
            Datenschutz-Aufsichtsbehörde zu beschweren. Zuständig ist der
            Landesbeauftragte für den Datenschutz und die Informationsfreiheit
            Baden-Württemberg (LfDI). Im Patientenprotokoll erfolgt eine
            Berichtigung als Nachtrag; der ursprüngliche Eintrag bleibt zum
            Nachweis der Versorgung erhalten (Abschnitt 14).
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            3. Hosting
          </Title>
          <Text>
            Die Anwendung läuft auf Servern eines Hosting-Dienstleisters in
            Deutschland. Der Dienstleister verarbeitet die anfallenden Daten in
            unserem Auftrag auf Grundlage eines Vertrags zur
            Auftragsverarbeitung (Art. 28 DSGVO), der auch Gesundheitsdaten
            abdeckt. Technisch bedingt können auf Ebene des Servers bzw. des
            vorgelagerten Reverse-Proxy (Caddy) Protokolldateien anfallen (etwa
            mit IP-Adressen und Zeitpunkt des Zugriffs), die dem sicheren und
            stabilen Betrieb dienen. Rechtsgrundlage ist unser berechtigtes
            Interesse an einem sicheren Betrieb (Art. 6 Abs. 1 lit. f DSGVO).
          </Text>
          <Text>
            Datenbank und Uploads werden regelmäßig gesichert. Die Sicherungen
            sind verschlüsselt und werden rotierend überschrieben.
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            4. Zugriffsdaten und Schutz vor Missbrauch
          </Title>
          <Text>
            Bei der Anmeldung und beim Ändern des Passworts wird Ihre IP-Adresse
            ausschließlich vorübergehend und ausschließlich im Arbeitsspeicher
            verwendet, um wiederholte fehlgeschlagene Versuche zu begrenzen
            (Schutz vor automatisierten Angriffen). Bei Anmeldeversuchen
            speichert die Anwendung im Systemprotokoll den Nutzernamen (nur bei
            existierenden Konten), den Zeitpunkt, das Ergebnis und eine gekürzte
            IP-Adresse (IPv4 ohne letzte Stelle, IPv6 auf die ersten 48 Bit
            gekürzt). Das Systemprotokoll dient der Sicherheit der Anwendung und
            ist nur für Administratoren einsehbar. Anmeldeeinträge werden nach
            90 Tagen automatisch gelöscht. Rechtsgrundlage ist unser
            berechtigtes Interesse an der IT-Sicherheit (Art. 6 Abs. 1 lit. f
            DSGVO).
          </Text>
          <Text>
            Für die Kontosperre speichert die Anwendung jeden fehlgeschlagenen
            Anmeldeversuch mit dem eingegebenen Nutzernamen in Kleinbuchstaben
            und dem Zeitpunkt, auch wenn es kein Konto dieses Namens gibt, sowie
            eine daraus folgende Sperre. Diese Einträge gelten 15 Minuten und
            werden danach, spätestens nach einem Tag, gelöscht.
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            5. Nutzerkonto und Anmeldung
          </Title>
          <Text>
            Zur Nutzung der geschützten Bereiche ist eine Anmeldung mit
            Nutzername und Passwort erforderlich; Admin und Führung melden sich
            zusätzlich mit einem zweiten Faktor an, mit eingeschaltetem
            Patientenprotokoll alle Rollen außer Helfern. Gespeichert werden
            Nutzername, das Passwort ausschließlich als kryptografischer Hash
            (bcrypt, im Klartext nicht rekonstruierbar) sowie die zugewiesene
            Rolle. Nach erfolgreicher Anmeldung wird ein technisch notwendiges
            Cookie (Bezeichnung „__Host-einsatz_session") gesetzt, das
            ausschließlich der Aufrechterhaltung der Sitzung dient. Es ist als
            „httpOnly" gesetzt und nur über HTTPS gültig. Da dieses Cookie für
            den Betrieb unbedingt erforderlich ist, bedarf es keiner
            Einwilligung (§ 25 Abs. 2 TDDDG). Rechtsgrundlage der
            Kontoverarbeitung ist die Bereitstellung des Dienstes bzw. unser
            berechtigtes Interesse (Art. 6 Abs. 1 lit. b und f DSGVO).
          </Text>
          <Text>
            Für Helfer speichert die Anwendung zusätzlich Vor- und Nachname, die
            Gliederung (Ortsverein) und, falls angegeben, eine E-Mail-Adresse
            (siehe unten); der Nutzername wird daraus gebildet. Führung und
            Admin können Helfer vorab anlegen, damit sie eingeteilt werden
            können, bevor sie ein Konto nutzen. Wer den Registrierungs-QR eines
            Dienstes scannt, legt ein Konto an oder meldet sich an; festgehalten
            werden dann im technischen Einsatzprotokoll, dass und wann die
            Person anwesend war. Eine Einladung gilt sieben Tage; gespeichert
            ist nur ein Hash des Links. Die Sitzung eines Helfers endet
            spätestens nach 12 Stunden.
          </Text>
          <Text>
            Für Helfer, Führung und Admin kann eine E-Mail-Adresse hinterlegt
            werden, freiwillig. Sie dient der Einladung, dem Zurücksetzen eines
            vergessenen Passworts („Passwort vergessen?“) und Hinweisen, wenn
            sich Passwort oder Adresse des Kontos ändern. Ein Link zum
            Zurücksetzen gilt 60 Minuten und nur einmal; gespeichert ist nur ein
            Hash des Links, gelöscht wird er nach einem Tag. Wer keine Adresse
            hinterlegt, bekommt ein neues Passwort über Führung oder Admin. Die
            Adresse lässt sich auf der Kontoseite ändern oder entfernen.
          </Text>
          <Text>
            Eine Sitzung endet, wenn sie 24 Stunden lang nicht genutzt wurde,
            spätestens aber 30 Tage nach der Anmeldung. Beim Abmelden endet die
            Sitzung sofort; mit „Überall abmelden" beenden Sie alle Ihre anderen
            Sitzungen, etwa auf anderen Geräten.
          </Text>
          <Text>
            Nach einer vollständigen Anmeldung setzt die Anwendung zusätzlich
            das Cookie „__Host-einsatz_geraet" (httpOnly, nur über HTTPS). Es
            enthält eine zufällige Gerätekennung; auf dem Server liegt nur deren
            Hash zusammen mit dem Konto, der Zahl der Fehlversuche auf diesem
            Gerät und dem Zeitpunkt der letzten Anmeldung. Es dient allein dem
            Schutz Ihres Kontos: Auf einem Gerät, auf dem Sie sich schon
            angemeldet haben, gilt die Kontosperre nach Fehlversuchen nicht, die
            sonst auch Dritte auslösen könnten. Die Angaben werden 90 Tage nach
            der letzten Anmeldung auf dem Gerät gelöscht, ebenso bei
            Zurücksetzen, Rollenwechsel oder Deaktivieren des Kontos. Auch
            dieses Cookie ist unbedingt erforderlich (§ 25 Abs. 2 TDDDG).
          </Text>
          <Text>
            Für den Offline-Modus der Lageansicht (Netzausfall im
            Einsatzleitwagen) speichert die Anwendung im Browser des Geräts:
            noch nicht übertragene ETB-Einträge mit Text, Von, An, Weg, Name und
            Erfassungszeit, bis der Server sie angenommen hat; die zuletzt
            geladene Lageansicht eines Rahmeneinsatzes; Programmdateien und
            Kartenkacheln, auch einen vorab gespeicherten Kartenausschnitt.
            Darin stehen keine Patientendaten; Patientenprotokoll, Mobilansicht
            und Helfergeräte speichern nichts für den Offline-Betrieb.
            Abmelden löscht alles davon auf diesem Gerät. Auch diese
            Speicherung ist für die gewünschte Funktion unbedingt erforderlich
            (§ 25 Abs. 2 TDDDG).
          </Text>
          <Text>
            Wer sich mit einem Passkey anmeldet, für den speichert die Anwendung
            je Passkey nur dessen öffentlichen Schlüssel, eine Kennung, einen
            Nutzungszähler, die selbst gewählte Bezeichnung sowie wann er
            hinzugefügt und zuletzt genutzt wurde. Fingerabdruck, Gesichtsbild
            oder Geräte-PIN verlassen das Gerät nicht. Ein Passkey wird
            gelöscht, sobald Sie ihn auf der Kontoseite entfernen.
          </Text>
          <Text>
            Für die Zwei-Faktor-Anmeldung mit Authenticator-App speichert die
            Anwendung das TOTP-Geheimnis verschlüsselt, den zuletzt genutzten
            Zeitschritt und die Wiederherstellungscodes nur als Hash. Für ein
            Konto, das sich nur per Passkey anmeldet, erzeugt ein Admin einen
            Einrichtungslink; gespeichert werden dessen Hash, wer ihn erzeugt
            hat und bis wann er gilt.
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            6. Einsatzdaten und Einsatztagebuch (ETB)
          </Title>
          <Text>
            Im Rahmen der Lageführung werden Rahmeneinsätze und deren
            Dokumentation verarbeitet: Einträge im Einsatztagebuch (Freitext,
            Uhrzeit, Angabe des Urhebers) sowie die Kartenobjekte der Lagekarte:
            Kartenzeichen, Bereiche, KML-Ebenen und Bild-Overlays (etwa
            hochgeladene Lagepläne). Zweck ist die Dokumentation und Führung des
            Rahmeneinsatzes. Einträge im Einsatztagebuch werden revisionssicher
            geführt: Korrekturen werden als eigene Fassung gespeichert, frühere
            Fassungen bleiben zu Nachweiszwecken erhalten, solange der
            Rahmeneinsatz besteht.
          </Text>
          <Text>
            Während des Einsatzes lässt sich ein Zwischenstand des
            Einsatztagebuchs als PDF herunterladen, für den Fall, dass auf
            Papier weitergearbeitet werden muss; er wird nicht gespeichert. Mit
            dem Abschluss entsteht ein unveränderliches Archiv als PDF/A, das
            beim Rahmeneinsatz gespeichert wird. Im Bereitstellungsraum erfasst
            die Anwendung je Fahrzeug Ansprechpartner und Telefonnummer, soweit
            angegeben.
          </Text>
          <Text>
            Entsprechend dem oben genannten Grundsatz ist die Anwendung auf
            lagebezogene, taktische Angaben ohne Personenbezug ausgelegt;
            personenbezogene Daten Dritter sollen nicht eingegeben werden. Der
            bei jedem Eintrag erfasste Urheber sowie der Zeitpunkt betreffen die
            angemeldeten Nutzenden und dienen der Nachvollziehbarkeit der
            Dokumentation. Rechtsgrundlage ist insoweit unser berechtigtes
            Interesse an einer nachvollziehbaren Einsatzdokumentation (Art. 6
            Abs. 1 lit. f DSGVO). Wie lange ein Rahmeneinsatz aufbewahrt wird,
            ist in Abschnitt 13 beschrieben.
          </Text>
          <Text>
            Ist einem Kartenzeichen ein GPS-Tracker (Traccar) zugeordnet, zeigt
            es die zuletzt gemeldete Position mit ihrem Zeitpunkt. Den Weg hält
            die Anwendung als Fahrzeugspur fest (ein Punkt je 25 m Bewegung,
            sonst alle fünf Minuten) und nimmt ihn in den Einsatzbericht auf;
            die Spur wird wie der Rahmeneinsatz aufbewahrt. Ein Tablet in einem
            Bereitstellungsraum („BR-Tablet“) meldet sich mit einem eigenen
            Gerätekonto an; die Führung teilt es dem Raum zu, und im technischen
            Protokoll steht, wer es wann zugeteilt hat.
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            7. Ansichtslinks
          </Title>
          <Text>
            Ein Rahmeneinsatz kann rein lesende Ansichtslinks bereitstellen,
            über die die Lagekarte ohne Anmeldung nur betrachtet wird. Über
            einen Ansichtslink wird kein Standort abgefragt oder übertragen; er
            begründet gegenüber der oben beschriebenen Kartendarstellung und
            Ortssuche keine weitergehende Verarbeitung personenbezogener Daten.
          </Text>
          <Text>
            Ein Ansichtslink kann in der Lageführung jederzeit widerrufen
            werden. Beim Abschließen eines Rahmeneinsatzes werden alle seine
            Ansichtslinks widerrufen. Ein widerrufener Link zeigt danach nur
            noch „Zugang beendet", auch wenn der Rahmeneinsatz wieder geöffnet
            wird. Zum Nachweis bleibt er mit Bezeichnung, Ersteller und den
            Zeitpunkten von Erstellen und Widerruf beim Rahmeneinsatz
            gespeichert; vom Link selbst nur ein Hash, der keinen Zugang mehr
            gibt.
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            8. Kartendarstellung
          </Title>
          <Text>
            Für die Darstellung der Karte lädt der Server der Anwendung
            Kartenkacheln vom Bundesamt für Kartographie und Geodäsie (BKG,
            Domain „sgx.geodatenzentrum.de“; Karte, Karte grau und Gelände) und
            vom Landesamt für Geoinformation und Landentwicklung
            Baden-Württemberg (LGL, Domain „owsproxy.lgl-bw.de“; Luftbild und
            Straßennamen) und gibt sie an Ihren Browser weiter. Die Dienste
            erhalten dabei nur die IP-Adresse des Servers und die Lage der
            abgerufenen Kachel, nicht Ihre IP-Adresse. Beide sind Behörden in
            Deutschland; Daten gehen in kein Drittland. Abgerufene Kacheln hält
            der Server bis zu sieben Tage im Arbeitsspeicher vor.
            Rechtsgrundlage ist unser berechtigtes Interesse an einer
            funktionsfähigen Kartendarstellung (Art. 6 Abs. 1 lit. f DSGVO).
          </Text>
          <Text>
            Ihr Browser kontaktiert bei der Nutzung der Anwendung keinen
            externen Dienst; alle Inhalte lädt er von der Anwendung selbst.
            Ausnahme ist der Push-Dienst seines Herstellers, wenn Sie
            Benachrichtigungen einschalten (Abschnitt 15). Die Kartenkacheln,
            die Ortssuche (Abschnitt 9), What3Words (Abschnitt 10) und der Abruf
            von KML-Adressen und -Icons (Abschnitt 11) erfolgen über den Server.
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            9. Ortssuche (Photon)
          </Title>
          <Text>
            Für die Suche nach Adressen und Orten wird der Dienst Photon (Domain
            „photon.komoot.io") genutzt. Die Suchanfrage wird serverseitig durch
            die Anwendung an den Dienst weitergeleitet, sodass hierbei nicht
            Ihre Browser-IP-Adresse, sondern die des Servers übermittelt wird.
            Übertragen werden die von Ihnen eingegebenen Suchbegriffe. Beim
            Anlegen eines Einsatzes wird dessen Ort nur auf Knopfdruck („Auf
            Karte suchen“) an „photon.komoot.io“ übermittelt, zusammen mit den
            Koordinaten der Kartenmitte, damit nahe Treffer bevorzugt werden;
            ohne diesen Knopf verlässt der Ort die Anwendung nicht.
            Rechtsgrundlage ist unser berechtigtes Interesse an einer
            funktionsfähigen Ortssuche (Art. 6 Abs. 1 lit. f DSGVO).
          </Text>
          <Text>
            Ebenso nur auf Knopfdruck („Nächste Adresse“ in der Standortanzeige
            der Lagekarte, oder „Auf Karte suchen“ für eine What3Words-Adresse
            im Ort eines Einsatzes) übermittelt der Server die Koordinaten des
            Punkts an „photon.komoot.io“, um die nächste Adresse zu ermitteln.
            Über Ansichtslinks und im Patientenprotokoll ist das nicht
            verfügbar.
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            10. What3Words
          </Title>
          <Text>
            Auf ausdrücklichen Knopfdruck ermittelt die Anwendung über den
            Dienst What3Words der what3words limited (London, Vereinigtes
            Königreich; Domain „api.what3words.com“) die What3Words-Adresse
            eines Punkts oder den Punkt zu einer What3Words-Adresse. Übertragen
            werden dabei die Koordinaten eines Punkts (Knopf „What3Words“ in der
            Standortanzeige) bzw. die drei Wörter einer What3Words-Adresse
            (Knopf „Auflösen“ in der Kartensuche). Die Anfrage wird serverseitig
            durch die Anwendung weitergeleitet, sodass nicht Ihre
            Browser-IP-Adresse, sondern die des Servers übermittelt wird; ohne
            diese Knöpfe, also nur auf Knopfdruck, verlässt kein Ort die
            Anwendung. Über einen Ansichtslink und im Patientenprotokoll ist
            What3Words nicht verfügbar. Für das Vereinigte Königreich besteht
            ein Angemessenheitsbeschluss der EU-Kommission (Art. 45 DSGVO).
            Rechtsgrundlage ist unser berechtigtes Interesse an einer
            eindeutigen Ortsangabe im Einsatz (Art. 6 Abs. 1 lit. f DSGVO).
          </Text>
          <Text>
            Steht im Ort eines Einsatzes eine What3Words-Adresse, übermittelt
            der Server die drei Wörter nur auf Knopfdruck („Auf Karte suchen“)
            an What3Words. Zur Dokumentation des Einsatzes wird der Ort dann mit
            Straße und What3Words-Adresse vermerkt und mit dem Einsatz
            gespeichert, die Einsatzstelle als Koordinate. Darüber hinaus werden
            keine weiteren What3Words-Daten gespeichert; Ergebnisse in der
            Standortanzeige und der Kartensuche werden nur angezeigt.
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            11. Abruf von KML-Adressen und -Icons
          </Title>
          <Text>
            Wird eine KML-Ebene über eine Adresse (URL) eingebunden oder neu
            geladen, ruft der Server der Anwendung diese Adresse ab. Ebenso ruft
            er bei eingebundenen Adressen wie bei hochgeladenen KML- und
            KMZ-Dateien die darin verknüpften weiteren KML-Dateien
            (NetworkLinks) und die Icons der Kartenobjekte ab. Der jeweilige
            Anbieter erhält dabei die IP-Adresse des Servers und die abgerufene
            Adresse, nicht Ihre IP-Adresse. Die Icons werden in die gespeicherte
            KML-Ebene eingebettet, sodass auch beim späteren Betrachten der
            Karte kein Browser diese Anbieter kontaktiert. Rechtsgrundlage ist
            unser berechtigtes Interesse an der Darstellung externer
            Lageinformationen (Art. 6 Abs. 1 lit. f DSGVO).
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            12. Datei-Uploads (Lagepläne und Overlays)
          </Title>
          <Text>
            Hochgeladene Bild- und Lageplan-Dateien werden serverseitig
            verarbeitet und im Dateispeicher des Servers abgelegt. Diese Dateien
            können personenbezogene Inhalte enthalten, soweit sie durch die
            Nutzenden hochgeladen werden. Zweck ist die Darstellung als Overlay
            auf der Lagekarte. Die Dateien werden zusammen mit dem Rahmeneinsatz
            aufbewahrt (Abschnitt 13).
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            13. Speicherdauer und Löschung
          </Title>
          <Text>
            Ein Rahmeneinsatz wird mit seinem Einsatztagebuch einschließlich
            früherer Fassungen, seinen Kartenobjekten und seinen Uploads ohne
            automatische Löschfrist aufbewahrt. Für Patientenprotokolle gilt
            eine Frist von 10 Jahren (Patientenprotokoll, Abschnitt 14).
          </Text>
          <Text>
            Sitzungen enden nach 24 Stunden ohne Nutzung, spätestens nach 30
            Tagen (Abschnitt 5). Ansichtslinks werden widerrufen und bleiben
            beim Rahmeneinsatz gespeichert (Abschnitt 7).
          </Text>
          <Text>
            Nutzerkonten bleiben bestehen, bis ein Admin sie zuerst deaktiviert
            und dann löscht. Mit dem Konto werden Passwort-Hash, Passkeys,
            TOTP-Geheimnis und Wiederherstellungscodes, Sitzungen, bekannte
            Geräte, Einrichtungslinks, Zuweisungen und die Fehlversuche unter
            dem Nutzernamen gelöscht. Der Nutzername bleibt als Urheber im
            Einsatztagebuch, im technischen Einsatzprotokoll und im
            Systemprotokoll stehen, damit die Dokumentation nachvollziehbar
            bleibt (Art. 17 Abs. 3 DSGVO); damit er dort eindeutig bleibt, kann
            ihn danach kein neues Konto erhalten.
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            14. Patientenprotokoll
          </Title>
          <Text>
            Im Sanitätsdienst dokumentieren Helfer die Versorgung von Patienten
            im Patientenprotokoll. Verarbeitet werden die Angaben des
            Protokolls: Personalien (Name, Geburtsdatum, Anschrift, Telefon),
            Einsatz- und Zeitangaben, Befund, Messwerte, Maßnahmen,
            Verdachtsdiagnose, Übergabe an den Rettungsdienst oder Entlassung,
            Unterschriften und Erklärungen (etwa eine Verweigerung). Das sind
            Gesundheitsdaten. Zweck ist die Dokumentation der Versorgung, die
            Übergabe an den Rettungsdienst und der Nachweis der erbrachten
            Leistung. Rechtsgrundlage ist Art. 9 Abs. 2 lit. h DSGVO in
            Verbindung mit § 22 Abs. 1 Nr. 1 lit. b BDSG
            (Gesundheitsversorgung).
          </Text>
          <List spacing="xs">
            <ListItem>
              Die Inhalte werden mit einem eigenen Schlüssel je Rahmeneinsatz
              verschlüsselt (AES-256-GCM) und in einem getrennten Bereich der
              Datenbank gespeichert, an den nur das Patientenmodul herankommt.
            </ListItem>
            <ListItem>
              Schreiben darf nur die Stelle, die den Patienten gerade versorgt
              (Unfallhilfsstelle oder eingeteilter Helfer). Ein Helfer liest
              seine Protokolle bis 20 Minuten nach Übergabe oder Abschluss. Die
              Einsatzleitung liest mit, etwa um einen Patienten im Krankenhaus
              anzumelden; die Führungsassistenz im Einsatzleitwagen sieht dabei
              weder Name noch Anschrift noch Telefon.
            </ListItem>
            <ListItem>
              Wer Patientenprotokolle liest, muss sich mit zweitem Faktor
              angemeldet haben. Geräte der Unfallhilfsstelle sperren sich nach 5
              Minuten ohne Bedienung und werden mit PIN und dem Namen der
              bedienenden Person entsperrt.
            </ListItem>
            <ListItem>
              Jeder Lesezugriff wird protokolliert (wer, mit welchem Gerät,
              wann, welches Protokoll, ohne Inhalte); gleiche Zugriffe innerhalb
              einer Minute ergeben einen Eintrag.
            </ListItem>
            <ListItem>
              Fundort und Anschrift gehen nicht an die Ortssuche (Abschnitt 9)
              oder What3Words (Abschnitt 10); nur der Standort des Geräts kann
              als Koordinate übernommen werden.
            </ListItem>
            <ListItem>
              Ein abgeschlossenes Protokoll ist unveränderbar; Korrekturen
              erfolgen als Nachtrag mit Zeit und Urheber. Nach Ende des
              Rahmeneinsatzes lesen nur noch Administratoren und Führung.
            </ListItem>
          </List>
          <Text>
            Helfer erfassen Patienten mit dem eigenen Nutzerkonto, solange sie
            auf ein Fahrzeug oder in eine Unfallhilfsstelle eingeteilt sind. Ein
            Tablet der Unfallhilfsstelle („UHS-Tablet“) meldet sich mit einem
            eigenen Gerätekonto an; wer es bedient, entsperrt es mit seinem
            Namen und einer persönlichen Tablet-PIN, von der nur ein Hash
            gespeichert wird. Jeder Eintrag steht unter dem Namen dieser Person.
          </Text>
          <Text>
            Mit dem Ende des Rahmeneinsatzes entsteht je Protokoll ein PDF/A zur
            Ablage, verschlüsselt wie die übrigen Inhalte. Protokolle, PDF/A und
            das Protokoll der Lesezugriffe werden 10 Jahre nach Ende des
            Rahmeneinsatzes automatisch gelöscht; danach wird der Schlüssel
            vernichtet, sodass auch ältere Sicherungen nicht mehr lesbar sind.
            Auskunft über ein Protokoll und alle Lesezugriffe darauf erhalten
            Patienten über den Verantwortlichen (Abschnitt 1).
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            15. Benachrichtigungen (Web Push)
          </Title>
          <Text>
            Helfer, Führung und Admins können auf „Mein Dienst“ freiwillig und
            je Gerät Benachrichtigungen einschalten und jederzeit dort wieder
            ausschalten; Abmelden schaltet sie auf dem Gerät ebenfalls aus. Sie
            ergänzen die Alarmierung und ersetzen sie nicht; eine Zustellung ist
            nicht garantiert, eine Quittung gibt es nicht. Benachrichtigt wird,
            wenn das Fahrzeug, auf dem Sie eingeteilt sind, einem Einsatz
            zugewiesen wird, wenn sich Ihre Einteilung ändert und, in einer UHS,
            wenn ein Patient angekündigt wird. Der Inhalt ist kurz: Funkrufname
            und Einsatznummer, Stelle und Funktion oder Name der UHS, Absender
            und erwartete Ankunft; kein Stichwort, keine Adresse und keine
            Angaben über Patienten.
          </Text>
          <Text>
            Beim Einschalten erzeugt Ihr Browser eine Adresse beim Push-Dienst
            seines Herstellers oder Betriebssystems (etwa Google Firebase Cloud
            Messaging bei Android und Chrome, Apple Push Notification Service
            bei iPhone und Safari, Mozilla bei Firefox, Microsoft bei Edge unter
            Windows) und zwei Schlüssel. Gespeichert werden diese Adresse, die
            Schlüssel, die Art des Geräts (etwa „iPhone“), Ihr Konto und der
            Zeitpunkt der letzten erfolgreichen Zustellung. Der Server schickt
            jede Benachrichtigung Ende-zu-Ende-verschlüsselt an diese Adresse;
            der Push-Dienst sieht den Inhalt nicht, aber die IP-Adresse des
            Servers, den Zeitpunkt und das Gerät, an das er zustellt. Die
            Anbieter sitzen überwiegend in den USA; Google, Apple und Microsoft
            sind nach dem EU-US Data Privacy Framework zertifiziert.
            Rechtsgrundlage ist Ihre Einwilligung beim Einschalten (Art. 6 Abs.
            1 lit. a DSGVO), die Sie durch Ausschalten jederzeit widerrufen
            können. Was noch nicht zugestellt ist, wird nach Zustellung,
            spätestens nach 6 Stunden gelöscht; die Angaben zum Gerät beim
            Ausschalten, beim Abmelden des Geräts beim Push-Dienst und mit dem
            Konto.
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            16. Keine automatisierte Entscheidungsfindung, kein Tracking
          </Title>
          <Text>
            Es findet keine automatisierte Entscheidungsfindung einschließlich
            Profiling statt. Die Anwendung setzt keine Analyse-, Tracking- oder
            Werbedienste ein.
          </Text>
        </Stack>

        <Stack gap="xs">
          <Title order={2} size="h4">
            Änderungen dieser Datenschutzerklärung
          </Title>
          <Text>
            Diese Datenschutzerklärung wird angepasst, sobald Änderungen an der
            Anwendung oder der Rechtslage dies erforderlich machen.
          </Text>
        </Stack>
      </Stack>
    </Container>
  );
}
