import { describe, expect, it } from "vitest";
import { tracksToGpx } from "./gpx";

describe("tracksToGpx", () => {
  it("writes one track per Fahrzeugspur with its points and times", () => {
    const gpx = tracksToGpx("2026-014 Stadtlauf", [
      {
        mapSymbolId: "a",
        traccarDeviceId: 7,
        label: "RK 83/1",
        points: [
          { lat: 48.9, lng: 9.2, at: new Date("2026-12-06T10:00:00Z") },
          { lat: 48.91, lng: 9.21, at: new Date("2026-12-06T10:01:00Z") },
        ],
      },
    ]);

    expect(gpx).toMatch(
      /^<\?xml version="1.0" encoding="UTF-8"\?>\n<gpx version="1.1"/,
    );
    expect(gpx).toContain(
      "<metadata><name>2026-014 Stadtlauf</name></metadata>",
    );
    expect(gpx).toContain("<name>RK 83/1</name>");
    expect(gpx).toContain(
      '<trkpt lat="48.900000" lon="9.200000"><time>2026-12-06T10:00:00.000Z</time></trkpt>',
    );
    expect(gpx).toContain('<trkpt lat="48.910000" lon="9.210000">');
  });

  it("escapes names", () => {
    const gpx = tracksToGpx("A & B", [
      { mapSymbolId: "a", traccarDeviceId: 1, label: "<KTW>", points: [] },
    ]);
    expect(gpx).toContain("<name>A &amp; B</name>");
    expect(gpx).toContain("<name>&lt;KTW&gt;</name>");
  });
});
