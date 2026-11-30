import { describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import {
  createImageOverlay,
  setImageOverlayVisibility,
} from "@/server/image-overlays/image-overlays";
import { closeIncident, createIncident } from "@/server/incidents/incidents";
import { createSingleIncident } from "@/server/incidents/single-incident";
import { createKmlOverlay, setKmlVisibility } from "@/server/kml/kml-overlays";
import { createMapSymbol } from "@/server/mapsymbols/map-symbols";
import { createVehicle } from "@/server/masterdata/vehicles";
import { setOrganizationDefaultView } from "@/server/settings/app-settings";
import {
  createVehicleSymbol,
  deployVehicle,
  requestSpeech,
} from "@/server/vehicles/frame-operation-vehicles";
import { freshDb } from "@/test/db";
import { PLACEMENT } from "@/test/frame-operation-fixture";

vi.mock("pdf-to-png-converter", () => ({ pdfToPng: vi.fn() }));

import { loadReadOnlySituationMap } from "./read-only-situation-map";

describe("loadReadOnlySituationMap", () => {
  it("names the Einsatzstelle of an Einzeleinsatz only as „Einsatz“", async () => {
    const db = await freshDb();
    const { frameOperationId } = await createSingleIncident(db, {
      title: "Brand Gartenhaus",
      site: { lat: 49, lng: 9 },
      actor: "chef",
    });

    const map = await loadReadOnlySituationMap(
      db,
      frameOperationId,
      "/view",
      "tok",
    );

    expect(map?.symbols[0].incident).toMatchObject({
      title: null,
      single: true,
    });
  });

  it("serves image overlays through the token route under the base path", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    const overlay = await anImageOverlay(db, op.id, "plan.webp");

    const map = await loadReadOnlySituationMap(db, op.id, "/view", "tok");

    expect(map?.token).toBe("tok");
    expect(map?.imageOverlays).toEqual([
      expect.objectContaining({
        imageUrl: `/view/tok/overlays/${overlay.id}?v=plan.webp`,
        aspect: 2,
      }),
    ]);
  });

  it("brings the organisation's Standardausschnitt for a Rahmeneinsatz without one", async () => {
    const db = await freshDb();
    await setOrganizationDefaultView(
      db,
      { lat: 49, lng: 9.3, zoom: 13 },
      "chef",
    );
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });

    const map = await loadReadOnlySituationMap(db, op.id, "/view", "tok");

    expect(map?.frameOperationDefaultView).toBeNull();
    expect(map?.organizationDefaultView).toEqual({
      lat: 49,
      lng: 9.3,
      zoom: 13,
    });
  });

  it("shows the status of a linked vehicle on its Kartenzeichen", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    const vehicle = await createVehicle(
      db,
      {
        callSign: "RK 83/1",
        vehicleType: "RTW",
        organizationalUnitId: null,
        defaultCrew: { leaders: 0, subLeaders: 1, crew: 2 },
        composition: null,
        traccarDevice: null,
      },
      "chef",
    );
    const deployed = await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: vehicle.id,
      actor: "anna",
    });
    await createVehicleSymbol(db, {
      id: deployed.id,
      lat: 50,
      lng: 8,
      actor: "anna",
    });
    await createMapSymbol(db, {
      frameOperationId: op.id,
      composition: {},
      lat: 50,
      lng: 8,
    });
    await requestSpeech(db, { id: deployed.id, request: 5, actor: "anna" });

    const map = await loadReadOnlySituationMap(db, op.id, "/view", "tok");

    expect(map?.symbols.map((s) => s.vehicle)).toEqual([
      { status: 2, speechRequest: 5 },
      null,
    ]);
  });

  it("shows an open Einsatzstelle only as „E 1“ and leaves a closed one out", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    const open = await createIncident(db, {
      frameOperationId: op.id,
      title: "Verletzter Läufer km 23",
      site: { lat: 50, lng: 8 },
      actor: "anna",
    });
    const closed = await createIncident(db, {
      frameOperationId: op.id,
      title: "Kreislauf",
      site: { lat: 51, lng: 8 },
      actor: "anna",
    });
    await closeIncident(db, { id: closed.id, actor: "anna" });

    const map = await loadReadOnlySituationMap(db, op.id, "/view", "tok");

    expect(map?.symbols).toEqual([
      expect.objectContaining({
        id: open.mapSymbolId,
        incident: {
          number: 1,
          title: null,
          callSigns: [],
          assigned: false,
          closed: false,
          ownsSite: true,
          single: false,
        },
      }),
    ]);
    expect(JSON.stringify(map)).not.toContain("Läufer");
  });

  it("leaves hidden KML-Ebenen and Bild-Overlays out", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    const kml = (name: string) =>
      createKmlOverlay(db, {
        frameOperationId: op.id,
        sourceType: "file",
        sourceUrl: null,
        name,
        content: `<kml><Placemark><name>${name}</name></Placemark></kml>`,
      });
    const visibleKml = await kml("Offen");
    const hiddenKml = await kml("Geheim");
    await setKmlVisibility(db, op.id, hiddenKml.id, false);
    const visibleImage = await anImageOverlay(db, op.id, "offen.webp");
    const hiddenImage = await anImageOverlay(db, op.id, "verdeckt.webp");
    await setImageOverlayVisibility(db, op.id, hiddenImage.id, false);

    const map = await loadReadOnlySituationMap(db, op.id, "/view", "tok");

    expect(map?.kmlOverlays.map((o) => o.id)).toEqual([visibleKml.id]);
    expect(map?.imageOverlays.map((o) => o.id)).toEqual([visibleImage.id]);
    expect(JSON.stringify(map)).not.toContain("Geheim");
    expect(JSON.stringify(map)).not.toContain(hiddenImage.id);
  });

  it("returns null when the Rahmeneinsatz no longer exists", async () => {
    const db = await freshDb();
    expect(
      await loadReadOnlySituationMap(
        db,
        "00000000-0000-0000-0000-000000000000",
        "/view",
        "tok",
      ),
    ).toBeNull();
  });
});

function anImageOverlay(db: Db, frameOperationId: string, fileName: string) {
  return createImageOverlay(db, {
    frameOperationId,
    filePath: `${frameOperationId}/${fileName}`,
    name: fileName,
    widthPx: 200,
    heightPx: 100,
    placement: PLACEMENT,
  });
}
