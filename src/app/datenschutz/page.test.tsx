import { describe, expect, it } from "vitest";
import { expectPublicPage } from "@/test/page-checks";
import { render, screen } from "@/test/render";
import DatenschutzPage from "./page";

expectPublicPage(DatenschutzPage);

describe("DatenschutzPage", () => {
  it("nennt den DRK-Kreisverband als Verantwortlichen und seinen Datenschutzbeauftragten", () => {
    render(<DatenschutzPage />);
    expect(screen.getByText("Datenschutzerklärung")).toBeInTheDocument();
    expect(
      paragraphsWith(
        /DRK-Kreisverband Ludwigsburg e\.V\./,
        /Monreposstr\. 53/,
        /71634 Ludwigsburg/,
      ),
    ).not.toHaveLength(0);
    expect(
      paragraphsWith(/Datenschutzbeauftragter/, /Lukmann Consulting GmbH/),
    ).not.toHaveLength(0);
    expect(screen.queryByText(/Jorgen|Hamburg|nicht bestellt/)).toBeNull();
  });

  it("beschreibt Benachrichtigungen als freiwillig, ohne Patientendaten, mit den Push-Diensten als Empfänger", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(
        /freiwillig/,
        /ersetzen sie nicht/,
        /keine Angaben über Patienten/,
      ),
    ).not.toHaveLength(0);
    expect(
      paragraphsWith(/Push-Dienst/, /Einwilligung/, /Ende-zu-Ende/),
    ).not.toHaveLength(0);
  });

  it("beschreibt die E-Mail-Adresse für Einladung und Passwort vergessen", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(
        /freiwillig/,
        /Passwort vergessen/,
        /60 Minuten/,
        /Hash des Links/,
      ),
    ).not.toHaveLength(0);
  });

  it("nennt die Aufsichtsbehörde in Baden-Württemberg", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(
        /Landesbeauftragte für den Datenschutz/,
        /Baden-Württemberg/,
      ),
    ).not.toHaveLength(0);
  });

  it("beschreibt das Hosting mit Auftragsverarbeitung, die Gesundheitsdaten abdeckt, und verschlüsselte Sicherungen", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(/Art\.\s+28 DSGVO/, /Gesundheitsdaten/),
    ).not.toHaveLength(0);
    expect(paragraphsWith(/Sicherungen/, /verschlüsselt/)).not.toHaveLength(0);
    expect(screen.queryByText(/IONOS/)).toBeNull();
  });

  it("beschreibt Kartendienst und Ansichtslinks", () => {
    render(<DatenschutzPage />);
    expect(
      screen.getByRole("heading", { name: /Kartendarstellung/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/MapTiler/)).toBeNull();
    expect(
      screen.getByRole("heading", { name: /Ansichtslinks/ }),
    ).toBeInTheDocument();
  });

  it("erwähnt keinen Gerätelink und keine Standortmeldung im Browser mehr", () => {
    render(<DatenschutzPage />);
    expect(screen.queryByText(/Gerätelink/)).toBeNull();
    expect(screen.queryByText(/Standortfreigabe/)).toBeNull();
    expect(screen.queryByText(/Standortmeldung/)).toBeNull();
  });

  it("verweist auf das Impressum", () => {
    render(<DatenschutzPage />);
    expect(screen.getByRole("link", { name: "Impressum" })).toHaveAttribute(
      "href",
      "/impressum",
    );
  });

  it("nennt BKG und LGL als Anbieter der Kartenkacheln, beide in Deutschland", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(
        /Bundesamt für Kartographie und Geodäsie/,
        /Landesamt für Geoinformation und Landentwicklung Baden-Württemberg/,
        /kein Drittland/,
      ),
    ).not.toHaveLength(0);
  });

  it("hält den Grundsatz fest: Gesundheitsdaten nur im Patientenprotokoll", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(/Grundsatz:/, /ausschließlich im Patientenprotokoll/),
    ).not.toHaveLength(0);
    expect(screen.queryByText(/insbesondere keine Gesundheits/)).toBeNull();
  });

  it("beschreibt das Patientenprotokoll: Daten, Grundlage, Schutz, Zugriffe und Frist", () => {
    render(<DatenschutzPage />);
    expect(
      screen.getByRole("heading", { name: "14. Patientenprotokoll" }),
    ).toBeInTheDocument();
    expect(
      paragraphsWith(/Gesundheitsdaten/, /Art\. 9 Abs\. 2 lit\. h DSGVO/),
    ).not.toHaveLength(0);
    for (const parts of [
      [/eigenen Schlüssel je Rahmeneinsatz/, /verschlüsselt/],
      [/Lesezugriff/, /protokolliert/],
      [/zweite[mn]? Faktor/],
      [/10 Jahre/, /automatisch gelöscht/, /Schlüssel/],
      [/UHS-Tablet/, /Tablet-PIN/, /Hash/],
      [/Nachtrag/],
      [/Ortssuche/, /nicht/],
    ]) {
      expect(
        screen.queryAllByText(
          (_, element) =>
            (element?.tagName === "P" || element?.tagName === "LI") &&
            parts.every((part) => part.test(element.textContent ?? "")),
        ),
      ).not.toHaveLength(0);
    }
  });

  it("keeps Photon and What3Words out of the Patientenprotokoll", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(/photon\.komoot\.io/, /Patientenprotokoll/),
    ).not.toHaveLength(0);
    expect(
      paragraphsWith(/api\.what3words\.com/, /Patientenprotokoll/),
    ).not.toHaveLength(0);
  });

  it("mentions the ETB as PDF while running and the archive at the close", () => {
    render(<DatenschutzPage />);
    expect(paragraphsWith(/Zwischenstand/, /PDF/, /Archiv/)).not.toHaveLength(
      0,
    );
  });

  it("enthält keine offenen Prüf-/Bestätigungshinweise mehr", () => {
    render(<DatenschutzPage />);
    expect(screen.queryByText(/zu prüfen|zu bestätigen/)).toBeNull();
  });

  it("keeps an Rahmeneinsatz with ETB, Kartenobjekte and Uploads, promising no deletion of it", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(
        /Einsatztagebuch/,
        /Kartenobjekte/,
        /Uploads/,
        /aufbewahrt/,
      ),
    ).not.toHaveLength(0);
    for (const promise of [
      /bis ein Admin ihn löscht/,
      /Mit dem Rahmeneinsatz werden alle zugehörigen/,
      /längstens bis der Rahmeneinsatz gelöscht/,
      /aufbewahrt und gelöscht/,
    ]) {
      expect(screen.queryByText(promise)).toBeNull();
    }
    expect(paragraphsWith(/ohne automatische Löschfrist/)).not.toHaveLength(0);
  });

  it("drops the promise of deletion once the purpose ends", () => {
    render(<DatenschutzPage />);
    expect(
      screen.queryByText(/sobald der Zweck ihrer Verarbeitung entfällt/),
    ).toBeNull();
  });

  it("states the session runtime: 24 hours without use, 30 days at most", () => {
    render(<DatenschutzPage />);
    expect(paragraphsWith(/24 Stunden/, /30 Tage/)).not.toHaveLength(0);
    expect(screen.queryByText(/rund 30 Tagen/)).toBeNull();
    expect(paragraphsWith(/„Überall abmelden"/)).not.toHaveLength(0);
  });

  it("describes what is stored about Helfer", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(/Helfer/, /Gliederung/, /Registrierungs-QR/, /anwesend/),
    ).not.toHaveLength(0);
  });

  it("names the production session cookie", () => {
    render(<DatenschutzPage />);
    expect(paragraphsWith(/„__Host-einsatz_session"/)).not.toHaveLength(0);
    expect(screen.queryByText(/„einsatz_session"/)).toBeNull();
  });

  it("names the known-device cookie and how long it lasts", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(/„__Host-einsatz_geraet"/, /90 Tage/, /Kontosperre/),
    ).not.toHaveLength(0);
  });

  it("describes what the offline mode keeps in the browser, and that logging out deletes it", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(
        /Offline-Modus/,
        /noch nicht übertragene ETB-Einträge/,
        /zuletzt geladene Lageansicht/,
        /Kartenkacheln/,
        /keine Patientendaten/,
        /Abmelden löscht/,
      ),
    ).not.toHaveLength(0);
  });

  it("describes the server-side fetch of KML addresses and icons", () => {
    render(<DatenschutzPage />);
    expect(screen.getByRole("heading", { name: /KML/ })).toBeInTheDocument();
    expect(
      paragraphsWith(/KML/, /Icons/, /Server/, /IP-Adresse des Servers/),
    ).not.toHaveLength(0);
  });

  it("describes the server-side fetch for uploaded KML files too", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(/hochgeladen/, /NetworkLinks/, /Icons/),
    ).not.toHaveLength(0);
  });

  it("states that a deleted user stays Urheber in the ETB", () => {
    render(<DatenschutzPage />);
    expect(paragraphsWith(/Nutzerkont/, /Urheber/)).not.toHaveLength(0);
    expect(screen.queryByText(/bis der Rahmeneinsatz gelöscht/)).toBeNull();
  });

  it("states that closing an Rahmeneinsatz revokes all its Ansichtslinks", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(/Abschließen/, /alle seine\s+Ansichtslinks/, /widerrufen/),
    ).not.toHaveLength(0);
  });

  it("keeps IP addresses in memory only, for login and password change", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(
        /IP-Adresse/,
        /Anmeldung/,
        /Ändern des Passworts/,
        /Arbeitsspeicher/,
      ),
    ).not.toHaveLength(0);
  });

  it("describes what is stored of a passkey, and that biometrics stay on the device", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(
        /je Passkey nur dessen öffentlichen Schlüssel/,
        /Fingerabdruck, Gesichtsbild oder Geräte-PIN verlassen das Gerät nicht\./,
        /sobald Sie ihn auf der Kontoseite entfernen/,
      ),
    ).not.toHaveLength(0);
  });

  it("describes the login attempts in the Systemprotokoll, with a shortened IP address", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(
        /Bei Anmeldeversuchen speichert die Anwendung im Systemprotokoll den Nutzernamen \(nur bei existierenden Konten\), den Zeitpunkt, das Ergebnis und eine gekürzte IP-Adresse \(IPv4 ohne letzte Stelle, IPv6 auf die ersten 48 Bit gekürzt\)\./,
        /Das Systemprotokoll dient der Sicherheit der Anwendung und ist nur für Administratoren einsehbar\./,
        /Anmeldeeinträge werden nach 90 Tagen automatisch gelöscht\./,
      ),
    ).not.toHaveLength(0);
    expect(
      screen.queryByText(/dauerhafte Speicherung der IP-Adresse/),
    ).toBeNull();
  });

  it("lists the stored Kartenobjekte in the glossary's terms", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(
        /Kartenzeichen/,
        /Bereiche/,
        /KML-Ebenen/,
        /Bild-Overlays/,
      ),
    ).not.toHaveLength(0);
    expect(screen.queryByText(/taktische Zeichen, Gebiete/)).toBeNull();
  });

  it("states that the browser contacts no external service, the tile servers only get the server's address", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(/Ihr Browser kontaktiert .* keinen\s+externen Dienst/),
    ).not.toHaveLength(0);
    expect(
      paragraphsWith(
        /sgx\.geodatenzentrum\.de/,
        /owsproxy\.lgl-bw\.de/,
        /nur die\s+IP-Adresse des Servers/,
      ),
    ).not.toHaveLength(0);
    expect(screen.queryByText(/direkt aus Ihrem Browser/)).toBeNull();
    expect(
      paragraphsWith(/Icons/, /kein Browser diese Anbieter kontaktiert/),
    ).not.toHaveLength(0);
  });

  it("says what the search for an Einsatzstelle sends to Photon, and that it runs only on request", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(
        /photon\.komoot\.io/,
        /„Auf Karte suchen“/,
        /Koordinaten der Kartenmitte/,
        /nur auf Knopfdruck/,
      ),
    ).not.toHaveLength(0);
  });

  it("says what the nearest address sends to Photon, and that it runs only on request", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(
        /„Nächste Adresse“/,
        /Koordinaten/,
        /photon\.komoot\.io/,
        /nur auf Knopfdruck/,
      ),
    ).not.toHaveLength(0);
  });

  it("names what3words, what it is sent, that the server sends it and only on request", () => {
    render(<DatenschutzPage />);
    expect(
      screen.getByRole("heading", { name: "10. What3Words" }),
    ).toBeInTheDocument();
    expect(
      paragraphsWith(
        /what3words limited/,
        /api\.what3words\.com/,
        /Koordinaten eines Punkts/,
        /drei Wörter/,
        /serverseitig/,
        /nur auf Knopfdruck/,
        /Ansichtslink/,
      ),
    ).not.toHaveLength(0);
  });

  it("says that the Ort of an Einsatz is resolved over What3Words only on request and keeps the address for documentation", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(
        /Ort eines Einsatzes/,
        /„Auf Karte suchen“/,
        /drei Wörter/,
        /nur auf Knopfdruck/,
        /Dokumentation/,
        /keine weiteren What3Words-Daten/,
      ),
    ).not.toHaveLength(0);
    expect(
      paragraphsWith(
        /Die Ergebnisse werden nur angezeigt und nicht gespeichert/,
      ),
    ).toHaveLength(0);
  });

  it("names the nearest address for the Ort of an Einsatz too", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(
        /„Nächste Adresse“/,
        /What3Words-Adresse im Ort eines Einsatzes/,
        /photon\.komoot\.io/,
      ),
    ).not.toHaveLength(0);
  });

  it("numbers its sections in order and points to the right ones", () => {
    render(<DatenschutzPage />);
    const numbers = screen
      .getAllByRole("heading", { level: 2 })
      .map((h) => Number.parseInt(h.textContent ?? "", 10))
      .filter((n) => !Number.isNaN(n));
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
    expect(
      paragraphsWith(
        /Ortssuche \(Abschnitt 9\)/,
        /What3Words \(Abschnitt 10\)/,
        /KML-Adressen und -Icons \(Abschnitt 11\)/,
      ),
    ).not.toHaveLength(0);
    expect(paragraphsWith(/ist in Abschnitt 13 beschrieben/)).not.toHaveLength(
      0,
    );
    expect(
      paragraphsWith(/Patientenprotokoll/, /Abschnitt 14/),
    ).not.toHaveLength(0);
  });

  it("names no external hosts but the tile servers, Photon and What3Words", () => {
    render(<DatenschutzPage />);
    expect(namedHosts()).toEqual([
      "api.what3words.com",
      "owsproxy.lgl-bw.de",
      "photon.komoot.io",
      "sgx.geodatenzentrum.de",
    ]);
    expect(screen.queryByText(/openstreetmap/i)).toBeNull();
    expect(
      paragraphsWith(/photon\.komoot\.io/, /serverseitig/),
    ).not.toHaveLength(0);
  });
});

describe("what the privacy statement says the application keeps and deletes", () => {
  it("says Ansichtslinks are revoked and kept, not deleted", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(/Ansichtslink/, /widerrufen/, /bleibt er/),
    ).not.toHaveLength(0);
    expect(paragraphsWith(/Ansichtslink.*gelöscht/)).toHaveLength(0);
  });

  it("names the way to delete an account and that the name stays in the protocols", () => {
    render(<DatenschutzPage />);
    expect(
      paragraphsWith(
        /deaktiviert\s+und dann löscht/,
        /Passkeys/,
        /Sitzungen/,
        /Nutzername bleibt als Urheber/,
        /kein neues Konto/,
      ),
    ).not.toHaveLength(0);
  });

  it.each([
    [
      "the failed logins with the typed name",
      [
        /fehlgeschlagenen/,
        /eingegebenen Nutzernamen/,
        /auch wenn es kein Konto/,
      ],
    ],
    [
      "the TOTP secret",
      [/TOTP-Geheimnis verschlüsselt/, /Wiederherstellungscodes/],
    ],
    ["the setup links", [/Einrichtungslink/, /Hash/]],
    [
      "the Traccar positions and the Fahrzeugspur",
      [/Traccar/, /zuletzt gemeldete Position/, /Fahrzeugspur/, /25 m/],
    ],
    ["the BR-Tablets", [/BR-Tablet/, /Gerätekonto/, /teilt es dem Raum zu/]],
  ])("names %s", (_what, parts) => {
    render(<DatenschutzPage />);
    expect(paragraphsWith(...parts)).not.toHaveLength(0);
  });
});

function paragraphsWith(...parts: RegExp[]): HTMLElement[] {
  return screen.queryAllByText(
    (_, element) =>
      element?.tagName === "P" &&
      parts.every((part) => part.test(element.textContent ?? "")),
  );
}

function namedHosts(): string[] {
  const text = [...document.body.querySelectorAll("p, li, h1, h2")]
    .map((element) => element.textContent)
    .join(" ")
    .replace(/\S+@\S+/g, "");
  const hosts = text.match(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/g);
  return [...new Set(hosts)].sort();
}
