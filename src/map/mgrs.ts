import {
  bandLatitudes,
  centralMeridianNorthing,
  fitsBand,
  fromUtm,
  toUtm,
  zoneExists,
} from "./utm";
import type { LatLng } from "./view";

/** Spaltenbuchstaben der 100-km-Quadrate, je nach Zone (Zone mod 3). */
const COLUMN_LETTERS = ["STUVWXYZ", "ABCDEFGH", "JKLMNPQR"];
/** Zeilenbuchstaben; in geraden Zonen um fünf Buchstaben versetzt. */
const ROW_LETTERS = "ABCDEFGHJKLMNPQRSTUV";
const ROW_CYCLE = 2000000;
const SQUARE = 100000;

const MGRS =
  /^(\d{1,2})\s*([C-HJ-NP-X])\s*([A-HJ-NP-Z])([A-HJ-NP-V])\s*(?:(\d+)|(\d+)\s+(\d+))?$/;

const rowOffset = (zone: number) => (zone % 2 === 0 ? 5 : 0);

/**
 * Die MGRS-Referenz eines Punkts auf 1 m, etwa „32U NE 65833 34035“; null
 * außerhalb von 80° S bis 84° N. Wie bei MGRS üblich wird auf den Meter
 * abgeschnitten, nicht gerundet: die Referenz nennt das Quadrat, in dem der
 * Punkt liegt.
 */
export function formatMgrs(position: LatLng): string | null {
  const utm = toUtm(position);
  if (!utm) return null;
  const easting = Math.floor(utm.easting);
  const northing = Math.floor(utm.northing);
  const column = COLUMN_LETTERS[utm.zone % 3][Math.floor(easting / SQUARE) - 1];
  const row =
    ROW_LETTERS[(Math.floor(northing / SQUARE) + rowOffset(utm.zone)) % 20];
  const digits = (value: number) => String(value % SQUARE).padStart(5, "0");
  return `${utm.zone}${utm.band} ${column}${row} ${digits(easting)} ${digits(northing)}`;
}

/**
 * Liest eine MGRS-Referenz mit oder ohne Leerzeichen (3 bis 5 Stellen je
 * Ost- und Nordwert); der Punkt ist die Mitte des genannten Quadrats. Null,
 * wenn der Text keine gültige Referenz ist.
 */
export function parseMgrs(text: string): LatLng | null {
  const match = MGRS.exec(text.trim().toUpperCase());
  if (!match) return null;
  const [, zoneText, band, columnLetter, rowLetter, joined, east, north] =
    match;
  const zone = Number(zoneText);
  if (!zoneExists(zone, band)) return null;

  let eastDigits = "";
  let northDigits = "";
  if (joined !== undefined) {
    if (joined.length % 2 !== 0) return null;
    eastDigits = joined.slice(0, joined.length / 2);
    northDigits = joined.slice(joined.length / 2);
  } else if (east !== undefined && north !== undefined) {
    eastDigits = east;
    northDigits = north;
  }
  // Mit weniger als drei Stellen wäre es ein Quadrat von 1 km oder mehr,
  // keine Stelle: dessen Mitte läge bis zu 700 m neben dem gemeinten Ort.
  if (
    eastDigits.length !== northDigits.length ||
    eastDigits.length < 3 ||
    eastDigits.length > 5
  ) {
    return null;
  }

  const column = COLUMN_LETTERS[zone % 3].indexOf(columnLetter);
  if (column < 0) return null;
  const rowIndex = (ROW_LETTERS.indexOf(rowLetter) - rowOffset(zone) + 20) % 20;

  // Die Mitte des genannten Quadrats.
  const size = 10 ** (5 - eastDigits.length);
  const within = (digits: string) => Number(digits) * size + size / 2;
  const easting = (column + 1) * SQUARE + within(eastDigits);
  const northingInCycle = rowIndex * SQUARE + within(northDigits);

  const limits = bandLatitudes(band);
  if (limits === null) return null;
  // Die Zeilenbuchstaben wiederholen sich alle 2000 km; ein Band ist kürzer.
  const bandMiddle = centralMeridianNorthing((limits.south + limits.north) / 2);
  const cycles = Math.round((bandMiddle - northingInCycle) / ROW_CYCLE);
  const northing = northingInCycle + cycles * ROW_CYCLE;

  const position = fromUtm(zone, band >= "N", easting, northing);
  return fitsBand(position.lat, band) ? position : null;
}
