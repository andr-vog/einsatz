import { describe, expect, it, vi } from "vitest";
import {
  AERIAL_CAPABILITIES_URL,
  AerialYears,
  FALLBACK_AERIAL_YEARS,
  parseAerialYears,
} from "./aerial-years";

/** Capabilities des Dienstes, verkürzt auf das, was zählt. */
const capabilities = (...years: string[]) => `<?xml version="1.0"?>
<WMS_Capabilities version="1.3.0">
  <Service><Name>WMS</Name></Service>
  <Capability>
    <Layer>
      <Title>HIST_DOP</Title>
      ${years
        .map(
          (year) => `<Layer queryable="0" opaque="0" noSubsets="0">
        <Name>${year}</Name>
        <Title>${year} Historisches Digitales Orthophoto</Title>
        <Style><Name>default</Name></Style>
      </Layer>`,
        )
        .join("\n")}
    </Layer>
  </Capability>
</WMS_Capabilities>`;

const xml = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: { "content-type": "text/xml;charset=UTF-8" },
  });

const HOUR = 60 * 60 * 1000;

describe("parseAerialYears", () => {
  it("reads the newest four flight years, oldest first", () => {
    expect(
      parseAerialYears(
        capabilities("2020", "2021", "2022", "2023", "2024", "2025", "2026"),
      ),
    ).toEqual(["2023", "2024", "2025", "2026"]);
  });

  it("sorts the years whatever order the service lists them in", () => {
    expect(parseAerialYears(capabilities("2025", "2023", "2024"))).toEqual([
      "2023",
      "2024",
      "2025",
    ]);
  });

  it("ignores the names of the service and the styles", () => {
    expect(parseAerialYears(capabilities("2024"))).toEqual(["2024"]);
  });

  it("ignores names that are no plausible flight year", () => {
    expect(
      parseAerialYears(capabilities("1999", "2024", "9999", "abcd")),
    ).toEqual(["2024"]);
  });

  it("says null when the service names no year", () => {
    expect(parseAerialYears(capabilities())).toBeNull();
    expect(parseAerialYears("<html>Wartung</html>")).toBeNull();
  });
});

describe("AerialYears", () => {
  it("asks the capabilities of the flight years' service", async () => {
    const fetch = vi.fn(async () => xml(capabilities("2024", "2025")));
    const years = new AerialYears(fetch);

    expect(await years.current(0)).toEqual(["2024", "2025"]);
    expect(fetch).toHaveBeenCalledWith(
      AERIAL_CAPABILITIES_URL,
      expect.objectContaining({ redirect: "error" }),
    );
    expect(new URL(AERIAL_CAPABILITIES_URL).searchParams.get("REQUEST")).toBe(
      "GetCapabilities",
    );
  });

  it("asks once a day, not for every tile", async () => {
    const fetch = vi.fn(async () => xml(capabilities("2024", "2025")));
    const years = new AerialYears(fetch);

    await years.current(0);
    await years.current(23 * HOUR);
    expect(fetch).toHaveBeenCalledTimes(1);

    fetch.mockResolvedValue(xml(capabilities("2024", "2025", "2026")));
    expect(await years.current(24 * HOUR)).toEqual(["2024", "2025", "2026"]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("shares one request between tiles that ask at the same time", async () => {
    const fetch = vi.fn(async () => xml(capabilities("2025")));
    const years = new AerialYears(fetch);

    const all = await Promise.all([years.current(0), years.current(0)]);

    expect(all).toEqual([["2025"], ["2025"]]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the service is unreachable", () => Promise.reject(new Error("down"))],
    ["the service answers with an error", async () => xml("", 503)],
    ["the answer names no year", async () => xml("<html>Wartung</html>")],
  ])(
    "uses the built-in years when %s, and asks again after an hour",
    async (_case, failing) => {
      const fetch = vi.fn(failing);
      const years = new AerialYears(fetch);
      vi.spyOn(console, "warn").mockImplementation(() => {});

      expect(await years.current(0)).toEqual(FALLBACK_AERIAL_YEARS);
      await years.current(HOUR - 1);
      expect(fetch).toHaveBeenCalledTimes(1);

      fetch.mockResolvedValue(xml(capabilities("2025", "2026")));
      expect(await years.current(HOUR)).toEqual(["2025", "2026"]);
    },
  );

  it("keeps the years it knows when a later request fails", async () => {
    const fetch = vi.fn(async () => xml(capabilities("2025", "2026")));
    const years = new AerialYears(fetch);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await years.current(0);

    fetch.mockRejectedValue(new Error("down"));
    expect(await years.current(24 * HOUR)).toEqual(["2025", "2026"]);
  });
});
