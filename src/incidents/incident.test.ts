import { describe, expect, it } from "vitest";
import {
  forViewLink,
  incidentLabel,
  incidentName,
  incidentSymbolDetail,
  incidentSymbolLabel,
  reportedAtFromTime,
  type SymbolIncident,
  siteHitNear,
  withClosedIncidents,
} from "./incident";

describe("incidentLabel", () => {
  it("is „E 3“ for the map and lists", () => {
    expect(incidentLabel(3)).toBe("E 3");
  });
});

describe("incidentName", () => {
  it("is „Einsatz 3“ for texts and the ETB", () => {
    expect(incidentName(3)).toBe("Einsatz 3");
  });
});

const incident = (over: Partial<SymbolIncident> = {}): SymbolIncident => ({
  number: 3,
  title: "Verletzter Läufer km 23",
  callSigns: ["RK 83/1", "RK 85/1"],
  assigned: true,
  closed: false,
  ownsSite: true,
  ...over,
});

describe("incidentSymbolLabel", () => {
  it("is the Bezeichnung alone without an Einsatz", () => {
    expect(incidentSymbolLabel("UHSt 3", null)).toBe("UHSt 3");
    expect(incidentSymbolLabel(undefined, undefined)).toBeUndefined();
  });

  it("is „E 3 Bezeichnung“ at its own Einsatzstelle", () => {
    expect(incidentSymbolLabel("E 3", incident())).toBe(
      "E 3 Verletzter Läufer km 23",
    );
  });

  it("adds the Einsatz behind the Bezeichnung of another Kartenzeichen", () => {
    expect(incidentSymbolLabel("UHSt 3", incident({ ownsSite: false }))).toBe(
      "UHSt 3 · E 3 Verletzter Läufer km 23",
    );
  });

  it("is only „E 3“ without a title, as on a view link", () => {
    expect(incidentSymbolLabel("E 3", incident({ title: null }))).toBe("E 3");
    expect(incidentSymbolLabel("", incident({ title: null }))).toBe("E 3");
  });
});

describe("incidentSymbolDetail", () => {
  it("lists the call signs of the assigned vehicles, or nothing", () => {
    expect(incidentSymbolDetail(incident())).toBe("RK 83/1, RK 85/1");
    expect(incidentSymbolDetail(incident({ callSigns: [] }))).toBeUndefined();
    expect(incidentSymbolDetail(null)).toBeUndefined();
  });
});

describe("withClosedIncidents", () => {
  const symbols = [
    { id: "plain", incident: null },
    { id: "open", incident: incident() },
    { id: "closed-own", incident: incident({ closed: true }) },
    {
      id: "closed-other",
      incident: incident({ closed: true, ownsSite: false }),
    },
  ];

  it("hides the own Einsatzstelle of a closed Einsatz and its mark elsewhere", () => {
    expect(withClosedIncidents(symbols, false)).toEqual([
      { id: "plain", incident: null },
      { id: "open", incident: incident() },
      { id: "closed-other", incident: null },
    ]);
  });

  it("shows everything with „Abgeschlossene zeigen“", () => {
    expect(withClosedIncidents(symbols, true)).toEqual(symbols);
  });
});

describe("forViewLink", () => {
  it("shows an open Einsatz only as its number and whether a vehicle is assigned, and hides closed ones", () => {
    expect(forViewLink(incident())).toEqual({
      number: 3,
      title: null,
      callSigns: [],
      assigned: true,
      closed: false,
      ownsSite: true,
    });
    expect(forViewLink(incident({ closed: true }))).toBeNull();
    expect(forViewLink(undefined)).toBeNull();
  });
});

describe("reportedAtFromTime", () => {
  // 14:30 in Berlin (MEZ), gleich in welcher Zeitzone der Rechner läuft.
  const now = new Date("2026-11-29T13:30:00Z");

  it("reads the time in Europe/Berlin: today at that time, or nothing without one", () => {
    expect(reportedAtFromTime("14:05", now)).toBe("2026-11-29T13:05:00.000Z");
    expect(reportedAtFromTime("", now)).toBeNull();
  });

  it("is yesterday for a time later than now, as just after midnight", () => {
    expect(reportedAtFromTime("23:50", now)).toBe("2026-11-28T22:50:00.000Z");
    const afterMidnight = new Date("2026-11-29T23:10:00Z"); // 00:10 in Berlin
    expect(reportedAtFromTime("23:55", afterMidnight)).toBe(
      "2026-11-29T22:55:00.000Z",
    );
  });

  it("follows summer time", () => {
    const summer = new Date("2026-07-01T10:00:00Z"); // 12:00 MESZ
    expect(reportedAtFromTime("11:00", summer)).toBe(
      "2026-07-01T09:00:00.000Z",
    );
  });
});

describe("siteHitNear", () => {
  const centre = { lat: 53.55, lng: 10.0 };

  it("takes the first hit within 25 km of the map centre, exactly", () => {
    const far = { label: "Hauptstraße 23, Bremen", lat: 53.08, lng: 8.8 };
    const near = { label: "Hauptstraße 23, Hamburg", lat: 53.6, lng: 10.1 };
    expect(siteHitNear([far, near], centre)).toEqual(near);
  });

  it("finds nothing when every hit is farther than 25 km, or there is none", () => {
    // ~27 km nördlich der Kartenmitte
    expect(
      siteHitNear([{ label: "Weit", lat: 53.8, lng: 10.0 }], centre),
    ).toBeNull();
    expect(siteHitNear([], centre)).toBeNull();
  });

  it("counts a hit at 24 km as found", () => {
    expect(
      siteHitNear([{ label: "Nah", lat: 53.766, lng: 10.0 }], centre),
    ).not.toBeNull();
  });
});

describe("the label of an Einzeleinsatz's Einsatzstelle", () => {
  const site = {
    number: 1,
    title: "Brand Gartenhaus",
    callSigns: [],
    assigned: false,
    closed: false,
    ownsSite: true,
    single: true,
  };

  it("names the Einsatz by its Bezeichnung, without „E 1“", () => {
    expect(incidentSymbolLabel("E 1", site)).toBe("Brand Gartenhaus");
  });

  it("says only „Einsatz“ on an Ansichtslink", () => {
    expect(incidentSymbolLabel("E 1", forViewLink(site))).toBe("Einsatz");
  });
});
