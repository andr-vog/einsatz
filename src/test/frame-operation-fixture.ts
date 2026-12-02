import { randomUUID } from "node:crypto";
import { createArea } from "@/server/areas/areas";
import { hashPassword } from "@/server/auth/password";
import { insertUser } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { createImageOverlay } from "@/server/image-overlays/image-overlays";
import { storeOverlayImage } from "@/server/image-overlays/image-storage";
import { appendEntry } from "@/server/journal/journal";
import { createKmlOverlay } from "@/server/kml/kml-overlays";
import { createMapSymbol } from "@/server/mapsymbols/map-symbols";
import { createVehicle } from "@/server/masterdata/vehicles";
import { createStation } from "@/server/strength/stations";
import {
  listStrengthReports,
  recordStrengthReport,
} from "@/server/strength/strength-reports";
import { createViewLink } from "@/server/viewlinks/view-links";

/** Je ein Objekt jeder Art in einem Rahmeneinsatz, dazu ein weiteres Konto. */
export interface Fixture extends MapObjects, JournalAndStrength {
  userId: string;
}

export const PLACEMENT = {
  centerLat: 50,
  centerLng: 8,
  scaleM: 10,
  rotationDeg: 0,
  opacity: 1,
};
export const STYLE = { color: "#e2001a", opacity: 0.4, label: "Zone" };
export const ENTRY = {
  text: "Lage ruhig",
  sender: null,
  recipient: null,
  channel: null,
};
const VALUES = {
  leaders: 1,
  subLeaders: 2,
  crew: 6,
  additionalPersonnel: 0,
  note: null,
};
/** Das Passwort jedes Kontos hier, auch des angemeldeten aus `signIn`. */
export const PASSWORD = "a-very-good-password";

/**
 * Je ein Objekt jeder Art in einem neuen Rahmeneinsatz ({@link oneOfEachIn} und
 * {@link journalAndStrengthIn}) und ein weiteres Konto.
 */
export async function oneOfEach(db: Db): Promise<Fixture> {
  const { id: frameOperationId } = await insertFrameOperation(db, {
    name: "Lage",
    description: null,
  });
  const mapObjects = await oneOfEachIn(db, frameOperationId);
  const journalAndStrength = await journalAndStrengthIn(db, frameOperationId);
  const user = await insertUser(db, {
    username: "berta",
    passwordHash: await hashPassword(PASSWORD),
    role: "fuehrung",
  });
  return { ...mapObjects, ...journalAndStrength, userId: user.id };
}

/** Ein Rahmeneinsatz mit den Objekten, die {@link journalAndStrengthIn} anlegt. */
export interface JournalAndStrength {
  frameOperationId: string;
  entryId: string;
  stationId: string;
  reportId: string;
}

/** Ein neuer Rahmeneinsatz mit {@link journalAndStrengthIn}, ohne Lagekarte. */
export async function aJournalAndStrength(db: Db): Promise<JournalAndStrength> {
  const { id: frameOperationId } = await insertFrameOperation(db, {
    name: "Lage",
    description: null,
  });
  return journalAndStrengthIn(db, frameOperationId);
}

/**
 * Im Rahmeneinsatz `frameOperationId` ein manueller ETB-Eintrag ({@link ENTRY}) und eine
 * Stelle mit einer Stärkemeldung ({@link VALUES}).
 */
export async function journalAndStrengthIn(
  db: Db,
  frameOperationId: string,
): Promise<JournalAndStrength> {
  const entry = await db.transaction((tx) =>
    appendEntry(tx, {
      frameOperationId,
      text: ENTRY.text,
      type: "manuell",
      author: "anna",
      route: ENTRY,
    }),
  );
  const station = await createStation(db, {
    frameOperationId,
    name: "UHSt 1",
    author: "anna",
  });
  await db.transaction((tx) =>
    recordStrengthReport(tx, {
      stationId: station.id,
      values: VALUES,
      author: "anna",
    }),
  );
  const [report] = await listStrengthReports(db, frameOperationId);
  return {
    frameOperationId,
    entryId: entry.id,
    stationId: station.id,
    reportId: report.id,
  };
}

/** Die Lagekarten-Objekte, die {@link oneOfEachIn} anlegt. */
export interface MapObjects {
  symbolId: string;
  areaId: string;
  kmlId: string;
  imageId: string;
  viewLinkId: string;
  /** Ein Fahrzeug der Stammdaten, das noch nirgends eingesetzt ist. */
  vehicleId: string;
  /** Ein eingesetztes Fahrzeug, ohne ETB-Eintrag angelegt. */
  frameOperationVehicleId: string;
  /** Ein offener Einsatz (Nummer 1) ohne Einsatzstelle, ohne ETB-Eintrag angelegt. */
  incidentId: string;
  /** Ein Bereitstellungsraum „BR Nord“, ohne ETB-Eintrag angelegt. */
  stagingRoomId: string;
  /** Ein Abschnitt „Nord“, ohne Protokolleintrag angelegt. */
  sectionId: string;
}

/**
 * Je ein Lagekarten-Objekt jeder Art im Rahmeneinsatz `frameOperationId`: ein
 * Kartenzeichen, ein Bereich, eine KML-Ebene, ein Bild-Overlay
 * mit gespeicherter Datei unter `UPLOADS_DIR` und ein Ansichtslink.
 */
export async function oneOfEachIn(
  db: Db,
  frameOperationId: string,
): Promise<MapObjects> {
  const symbol = await createMapSymbol(db, {
    frameOperationId,
    composition: { grundzeichen: "kraftfahrzeug-landgebunden" },
    lat: 53.55,
    lng: 9.99,
  });
  const area = await createArea(db, {
    frameOperationId,
    geometry: { shape: "circle", center: { lat: 53.5, lng: 10 }, radius: 100 },
    ...STYLE,
  });
  const kml = await createKmlOverlay(db, {
    frameOperationId,
    sourceType: "url",
    sourceUrl: "https://example.org/pegel.kml",
    name: "Pegel",
    content: "<kml>alt</kml>",
  });
  const image = await createImageOverlay(db, {
    frameOperationId,
    filePath: await storeOverlayImage(frameOperationId, Buffer.from("alt")),
    name: "Plan",
    widthPx: 1000,
    heightPx: 1000,
    placement: PLACEMENT,
  });
  const viewLink = await createViewLink(db, {
    frameOperationId,
    label: "Leitstelle",
  });
  return {
    symbolId: symbol.id,
    areaId: area.id,
    kmlId: kml.id,
    imageId: image.id,
    viewLinkId: viewLink.id,
    vehicleId: (await aVehicle(db)).id,
    frameOperationVehicleId: await aDeployedVehicleIn(db, frameOperationId),
    incidentId: await anIncidentIn(db, frameOperationId),
    sectionId: await aSectionIn(db, frameOperationId),
    stagingRoomId: await aStagingRoomIn(db, frameOperationId),
  };
}

/** Ein Bereitstellungsraum, direkt in der Tabelle angelegt: ohne ETB-Eintrag. */
async function aStagingRoomIn(
  db: Db,
  frameOperationId: string,
): Promise<string> {
  const id = randomUUID();
  await db.query(
    `INSERT INTO stations (id, frame_operation_id, name, kind)
     VALUES ($1, $2, 'BR Nord', 'bereitstellungsraum')`,
    [id, frameOperationId],
  );
  return id;
}

/** Ein offener Einsatz, direkt in der Tabelle angelegt: ohne ETB-Eintrag. */
async function anIncidentIn(db: Db, frameOperationId: string): Promise<string> {
  const id = randomUUID();
  await db.query(
    `INSERT INTO incidents (id, frame_operation_id, number, title, reported_at)
     VALUES ($1, $2, 1, 'Verletzter Läufer', now())`,
    [id, frameOperationId],
  );
  return id;
}

/** Ein Abschnitt, direkt in der Tabelle angelegt: ohne Protokolleintrag. */
async function aSectionIn(db: Db, frameOperationId: string): Promise<string> {
  const id = randomUUID();
  await db.query(
    "INSERT INTO sections (id, frame_operation_id, name) VALUES ($1, $2, 'Nord')",
    [id, frameOperationId],
  );
  return id;
}

/** Ein Fahrzeug der Stammdaten mit eindeutigem Funkrufnamen. */
function aVehicle(db: Db) {
  return createVehicle(
    db,
    {
      callSign: `RK ${randomUUID().slice(0, 8)}`,
      vehicleType: "RTW",
      organizationalUnitId: null,
      defaultCrew: { leaders: 0, subLeaders: 1, crew: 2 },
      composition: null,
      traccarDevice: null,
    },
    "chef",
  );
}

/**
 * Ein in den Rahmeneinsatz eingesetztes Fahrzeug. Direkt angelegt statt über
 * `deployVehicle`, damit die ETB-Nummern der übrigen Objekte bleiben.
 */
async function aDeployedVehicleIn(db: Db, frameOperationId: string) {
  const vehicle = await aVehicle(db);
  const id = randomUUID();
  await db.query(
    `INSERT INTO frame_operation_vehicles (id, frame_operation_id, vehicle_id, call_sign,
       vehicle_type, leaders, sub_leaders, crew)
     VALUES ($1, $2, $3, $4, 'RTW', 0, 1, 2)`,
    [id, frameOperationId, vehicle.id, vehicle.callSign],
  );
  return id;
}
