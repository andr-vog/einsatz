import { describe, expect, it } from "vitest";
import {
  countDuplicates,
  ENTRY_MARK,
  entryText,
  osmandUrl,
  percentile,
  readOptions,
  report,
  runId,
  summarize,
  userOfViewer,
} from "./lasttest-stats";

describe("percentile", () => {
  it("takes the nearest rank, and nothing from an empty series", () => {
    const values = [5, 1, 4, 2, 3, 10, 9, 8, 7, 6];
    expect(percentile(values, 50)).toBe(5);
    expect(percentile(values, 95)).toBe(10);
    expect(percentile([7], 95)).toBe(7);
    expect(percentile([], 50)).toBeNull();
  });
});

describe("summarize", () => {
  it("counts and names p50, p95 and the maximum", () => {
    expect(summarize([30, 10, 20])).toEqual({
      count: 3,
      p50: 20,
      p95: 30,
      max: 30,
    });
  });
});

describe("report", () => {
  it("names every series and the refreshes per Lageansicht and minute", () => {
    const text = report({
      incidentActions: [100],
      entryActions: [50, 70],
      liveLatencies: [200, 300],
      refreshes: Array.from({ length: 40 }, () => 120),
      missing: 0,
      positionsSent: 60,
      positionsFailed: 1,
      durationMs: 2 * 60_000,
      viewers: 2,
      writers: 3,
      duplicates: 0,
    });

    expect(text).toContain(
      "Lasttest: 2 Lageansichten, 3 schreibende Arbeitsplätze, Dauer 2.0 min",
    );
    expect(text).toContain("Doppelte Einträge am Ende: 0");
    expect(text).toMatch(/ETB-Eintrag \(Action\) +2 +p50 +50 ms/);
    expect(text).toContain("Neuladen je Lageansicht und Minute: 10.0");
    expect(text).toContain("Ortungen gesendet: 60, gescheitert: 1");
  });
});

describe("readOptions", () => {
  const env = {
    LT_BASE_URL: "https://kopie.example.org/",
    LT_USERS: "chef,anna,bernd",
  };

  it("has the defaults of the spec: 20 Lageansichten, 100 Einsätze, 1,000 entries", () => {
    expect(readOptions(env)).toMatchObject({
      baseUrl: "https://kopie.example.org",
      users: ["chef", "anna", "bernd"],
      viewers: 20,
      writers: 1,
      incidents: 100,
      entries: 1000,
      osmandUrl: null,
    });
  });

  it("refuses more Lageansichten than the accounts may keep live", () => {
    expect(() => readOptions({ ...env, LT_USERS: "chef,anna" })).toThrow(
      /mit 2 also höchstens 19 Ansichten/,
    );
  });

  it("lets several accounts write at once, each its own Arbeitsplatz", () => {
    expect(readOptions({ ...env, LT_WRITERS: "3" }).writers).toBe(3);
    expect(() => readOptions({ ...env, LT_WRITERS: "4" })).toThrow(
      /LT_WRITERS muss zwischen 1 und 3/,
    );
    expect(() => readOptions({ ...env, LT_WRITERS: "0" })).toThrow(
      /LT_WRITERS/,
    );
    expect(() =>
      readOptions({ ...env, LT_WRITERS: "3", LT_VIEWERS: "28" }),
    ).toThrow(/höchstens 27 Ansichten/);
  });

  it("refuses a missing address, a bad number and positions without devices", () => {
    expect(() => readOptions({ LT_USERS: "chef" })).toThrow(/LT_BASE_URL/);
    expect(() => readOptions({ ...env, LT_ENTRIES: "-1" })).toThrow(
      /LT_ENTRIES/,
    );
    expect(() =>
      readOptions({ ...env, LT_OSMAND_URL: "http://kopie:5055" }),
    ).toThrow(/LT_DEVICES/);
  });
});

describe("userOfViewer", () => {
  it("spreads the Lageansichten over the accounts, starting after the writer", () => {
    expect([0, 1, 2, 3].map((i) => userOfViewer(i, ["a", "b", "c"]))).toEqual([
      1, 2, 0, 1,
    ]);
  });
});

describe("osmandUrl", () => {
  it("sends id, position and time as OsmAnd parameters", () => {
    const url = new URL(
      osmandUrl(
        "http://kopie:5055/",
        "lasttest-1",
        0,
        0,
        new Date("2026-12-19T12:00:00Z"),
      ),
    );
    expect(url.searchParams.get("id")).toBe("lasttest-1");
    expect(url.searchParams.get("timestamp")).toBe("1797681600");
    expect(Number(url.searchParams.get("lat"))).toBeCloseTo(48.8975, 3);
  });
});

describe("countDuplicates", () => {
  it("counts each mark that stands more than once", () => {
    const a = entryText("ab12", 1);
    const b = entryText("ab12", 2);
    expect(countDuplicates(`${a}\n${b}\n${a}\n${a}`)).toBe(1);
    expect(countDuplicates(`${a}\n${b}`)).toBe(0);
  });
});

describe("entryText", () => {
  it("carries a mark of its run that finds the entry again", () => {
    expect([...entryText("ab12", 42).matchAll(ENTRY_MARK)][0][1]).toBe(
      "ab12-000042",
    );
    expect(runId()).toMatch(/^[a-z0-9]{4}$/);
  });
});
