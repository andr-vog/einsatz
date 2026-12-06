import type { Track } from "./track";

const escapeXml = (text: string) =>
  text.replace(
    /[<>&"']/g,
    (c) =>
      ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        '"': "&quot;",
        "'": "&apos;",
      })[c] ?? c,
  );

/**
 * Die Fahrzeugspuren als GPX 1.1, je Spur ein `<trk>` mit ihrem Namen, zum
 * Laden in jede Karten-App.
 */
export function tracksToGpx(name: string, tracks: Track[]): string {
  const trk = tracks.map(
    (track) =>
      `  <trk>
    <name>${escapeXml(track.label)}</name>
    <desc>Traccar-Gerät ${track.traccarDeviceId}</desc>
    <trkseg>
${track.points
  .map(
    (p) =>
      `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}"><time>${p.at.toISOString()}</time></trkpt>`,
  )
  .join("\n")}
    </trkseg>
  </trk>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Lageführung" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${escapeXml(name)}</name></metadata>
${trk.join("\n")}
</gpx>
`;
}
