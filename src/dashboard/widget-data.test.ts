import { describe, expect, it } from "vitest";
import { entry, incident, minutesAgo, NOW, vehicle } from "./data.fixtures";
import { WIDGET_INFO } from "./layout";
import {
  formatAge,
  incidentsToShow,
  isNewIncident,
  journalToShow,
  statusCounts,
  vehiclesToShow,
} from "./widget-data";

const ALL_VEHICLES = WIDGET_INFO.fahrzeuge.defaults;
const callSigns = (list: { callSign: string }[]) => list.map((v) => v.callSign);

describe("vehiclesToShow", () => {
  const fleet = [
    vehicle("RTW 10", { status: 2 }),
    vehicle("RTW 2", { status: 4, incidentNumber: 1 }),
    vehicle("KTW 1", {
      status: 2,
      vehicleType: "KTW",
      organizationalUnitName: "FF Remseck",
    }),
    vehicle("NEF 1", { status: 6, speechRequest: 5, vehicleType: "NEF" }),
  ];

  it("sorts by status with speech requests first, then by call sign", () => {
    expect(callSigns(vehiclesToShow(fleet, ALL_VEHICLES))).toEqual([
      "NEF 1",
      "KTW 1",
      "RTW 10",
      "RTW 2",
    ]);
  });

  it("sorts by call sign, numbers in order", () => {
    expect(
      callSigns(
        vehiclesToShow(fleet, { ...ALL_VEHICLES, sort: "funkrufname" }),
      ),
    ).toEqual(["KTW 1", "NEF 1", "RTW 2", "RTW 10"]);
  });

  it("shows only the Pool or only vehicles in an Einsatz", () => {
    expect(
      callSigns(vehiclesToShow(fleet, { ...ALL_VEHICLES, show: "einsatz" })),
    ).toEqual(["RTW 2"]);
    expect(
      vehiclesToShow(fleet, { ...ALL_VEHICLES, show: "pool" }),
    ).toHaveLength(3);
  });

  it("filters by status, Gliederung and type, ignoring case", () => {
    expect(
      callSigns(vehiclesToShow(fleet, { ...ALL_VEHICLES, states: [4, 6] })),
    ).toEqual(["NEF 1", "RTW 2"]);
    expect(
      callSigns(
        vehiclesToShow(fleet, {
          ...ALL_VEHICLES,
          organizationalUnit: "ff remseck ",
        }),
      ),
    ).toEqual(["KTW 1"]);
    expect(
      callSigns(vehiclesToShow(fleet, { ...ALL_VEHICLES, vehicleType: "nef" })),
    ).toEqual(["NEF 1"]);
  });
});

describe("statusCounts", () => {
  const fleet = [
    vehicle("A", { status: 2 }),
    vehicle("B", { status: 2, speechRequest: 0 }),
    vehicle("C", { status: 7 }),
  ];

  it("counts each status that occurs, in FMS order, and the speech requests", () => {
    expect(statusCounts(fleet, { states: [] })).toEqual({
      rows: [
        { status: 2, vehicles: 2 },
        { status: 7, vehicles: 1 },
      ],
      speechRequests: 1,
      total: 3,
    });
  });

  it("shows exactly the chosen states, also with none", () => {
    expect(statusCounts(fleet, { states: [3, 2] }).rows).toEqual([
      { status: 2, vehicles: 2 },
      { status: 3, vehicles: 0 },
    ]);
  });
});

describe("incidentsToShow", () => {
  const incidents = [
    incident(3),
    incident(1, { sectionName: "Nord" }),
    incident(2, { closedAt: minutesAgo(30) }),
    incident(4, { closedAt: minutesAgo(10) }),
    incident(5, { closedAt: minutesAgo(5 * 60) }),
  ];

  it("shows only open ones by number by default", () => {
    expect(
      incidentsToShow(incidents, WIDGET_INFO.einsaetze.defaults, NOW).map(
        (i) => i.number,
      ),
    ).toEqual([1, 3]);
  });

  it("adds closed ones of the last hours, newest first", () => {
    expect(
      incidentsToShow(incidents, { closedHours: 2, section: "" }, NOW).map(
        (i) => i.number,
      ),
    ).toEqual([1, 3, 4, 2]);
  });

  it("shows only one Abschnitt", () => {
    expect(
      incidentsToShow(incidents, { closedHours: 0, section: "nord" }, NOW).map(
        (i) => i.number,
      ),
    ).toEqual([1]);
  });
});

describe("journalToShow", () => {
  const journal = [
    entry("3", { channel: "Funk" }),
    entry("2", { manual: false }),
    entry("1", { channel: "Telefon" }),
  ];

  it("keeps the newest first, up to the count", () => {
    expect(
      journalToShow(journal, { count: 2, show: "alle" }).map(
        (e) => e.numberLabel,
      ),
    ).toEqual(["3", "2"]);
  });

  it("shows only manual ones or only radio", () => {
    expect(
      journalToShow(journal, { count: 9, show: "manuell" }).map(
        (e) => e.numberLabel,
      ),
    ).toEqual(["3", "1"]);
    expect(
      journalToShow(journal, { count: 9, show: "funk" }).map(
        (e) => e.numberLabel,
      ),
    ).toEqual(["3"]);
  });
});

describe("formatAge", () => {
  it.each([
    [0, "0 min"],
    [59, "59 min"],
    [65, "1 h 05"],
    [24 * 60 + 3 * 60, "1 d 3 h"],
    [-5, "0 min"],
  ])("%i minutes → %s", (minutes, text) => {
    expect(formatAge(minutesAgo(minutes), NOW)).toBe(text);
  });
});

describe("isNewIncident", () => {
  it("highlights an open Einsatz for two minutes after it was created", () => {
    expect(isNewIncident(incident(1, { openedAt: minutesAgo(1) }), NOW)).toBe(
      true,
    );
    expect(isNewIncident(incident(1, { openedAt: minutesAgo(3) }), NOW)).toBe(
      false,
    );
    expect(
      isNewIncident(
        incident(1, { openedAt: minutesAgo(1), closedAt: minutesAgo(0) }),
        NOW,
      ),
    ).toBe(false);
  });
});
