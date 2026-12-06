import { describe, expect, it } from "vitest";
import { NO_ROUTE } from "@/journal/entry-route";
import type { Db } from "@/server/db/db";
import {
  createFrameOperation,
  prepareFrameOperation,
} from "@/server/frame-operations/create-frame-operation";
import {
  closeFrameOperation,
  markFrameOperationNotConducted,
} from "@/server/frame-operations/frame-operation-lifecycle";
import { assign } from "@/server/helfer/assignments";
import { createHelfer } from "@/server/helfer/helfer";
import { addIncidentEntry, createIncident } from "@/server/incidents/incidents";
import { createSingleIncident } from "@/server/incidents/single-incident";
import { appendEntry, listEntries } from "@/server/journal/journal";
import { annulEntry, correctEntry } from "@/server/journal/journal-history";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import { findPatientDevice } from "@/server/patient-records/patient-devices";
import { placeRecord } from "@/server/patient-records/placements";
import { createRecord } from "@/server/patient-records/records";
import { createSection } from "@/server/sections/sections";
import {
  acceptVehicle,
  departVehicle,
  listStagingStays,
} from "@/server/staging/staging-stays";
import { createStation } from "@/server/strength/stations";
import { recordTrackPoints } from "@/server/tracks/track-points";
import { listUhsSections } from "@/server/uhs/uhs-sections";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  aUhs,
  signInUhsDevice,
  testPatientContext,
} from "@/test/patient-device";
import { loadArchiveContent, loadInterimContent } from "./archive-content";

async function closedWithEverything(db: Db) {
  const op = await createFrameOperation(db, {
    name: "Stadtlauf",
    description: "Sanitätsdienst",
  });
  const nord = await createSection(db, {
    frameOperationId: op.id,
    name: "Nord",
    actor: "anna",
  });
  const incident = await createIncident(db, {
    frameOperationId: op.id,
    title: "Läufer km 23",
    keyword: "RD 1",
    address: "Marktplatz 1",
    reporter: "Posten 4",
    sectionId: nord.id,
    actor: "anna",
  });
  await addIncidentEntry(db, {
    incidentId: incident.id,
    content: { text: "Patient übergeben", ...NO_ROUTE },
    actor: "bernd",
  });
  const entry = await appendEntry(db, {
    frameOperationId: op.id,
    text: "Ein Verletzter",
    type: "manuell",
    author: "anna",
    route: NO_ROUTE,
  });
  await correctEntry(
    db,
    entry.id,
    { text: "Zwei Verletzte", ...NO_ROUTE },
    "bernd",
  );
  const wrong = await appendEntry(db, {
    frameOperationId: op.id,
    text: "Irrtum",
    type: "manuell",
    author: "anna",
    route: NO_ROUTE,
  });
  await annulEntry(db, wrong.id, "bernd");
  await closeFrameOperation(db, op.id, "chef");
  return op;
}

describe("loadArchiveContent", () => {
  it("holds the head with who closed it and when", async () => {
    const db = await freshDb();
    const op = await closedWithEverything(db);

    const content = await loadArchiveContent(db, op.id);

    expect(content).toMatchObject({
      number: op.number,
      name: "Stadtlauf",
      description: "Sanitätsdienst",
      kind: "frame",
      startedAt: op.startedAt,
      closedBy: "chef",
    });
    expect(content.closedAt?.getTime()).toBeGreaterThanOrEqual(
      op.startedAt.getTime(),
    );
  });

  it("holds the whole Rahmen-ETB in number order, with versions and annulments", async () => {
    const db = await freshDb();
    const op = await closedWithEverything(db);

    const { journal } = await loadArchiveContent(db, op.id);

    expect(
      journal.map((e) => [e.number, e.state, e.text, e.revisions.length]),
    ).toEqual(
      (await listEntries(db, op.id)).map((e) => [
        String(e.number),
        e.state,
        e.text,
        e.revisions.length,
      ]),
    );
    expect(journal.find((e) => e.text === "Zwei Verletzte")).toMatchObject({
      revisions: [{ text: "Ein Verletzter", author: "anna" }],
    });
    expect(journal.find((e) => e.text === "Irrtum")).toMatchObject({
      state: "annulliert",
      annulledBy: "bernd",
      annulledAt: expect.any(Date),
    });
  });

  it("holds each Einsatz with its head, Abschnitt and own ETB", async () => {
    const db = await freshDb();
    const op = await closedWithEverything(db);

    const { incidents } = await loadArchiveContent(db, op.id);

    expect(incidents).toHaveLength(1);
    expect(incidents[0]).toMatchObject({
      label: "E 1",
      title: "Läufer km 23",
      keyword: "RD 1",
      address: "Marktplatz 1",
      reporter: "Posten 4",
      section: "Nord",
      openedBy: "anna",
      closedBy: "chef",
    });
    expect(incidents[0].journal.map((e) => e.text)).toContain(
      "Patient übergeben",
    );
  });

  it("holds the technisches Einsatzprotokoll in order", async () => {
    const db = await freshDb();
    const op = await closedWithEverything(db);

    const { log } = await loadArchiveContent(db, op.id);

    expect(log.map((e) => e.text)).toContain("Abschnitt „Nord“ angelegt");
    const times = log.map((e) => e.occurredAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("holds each Bereitstellungsraum with its stays, departed or not", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    const room = await createStation(db, {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    await createStation(db, {
      frameOperationId: op.id,
      name: "BR Süd",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    await createStation(db, {
      frameOperationId: op.id,
      name: "UHS 1",
      kind: "uhs",
      author: "anna",
    });
    const arrival = {
      vehicleType: "LF 20",
      organizationalUnitName: "FF Steinheim",
      crew: { leaders: 1, subLeaders: 1, crew: 7 },
      arrivedAt: null,
      contactName: "Gruppenführer Maier",
      contactPhone: "0170 1234567",
      note: "Pumpe defekt",
    };
    await acceptVehicle(db, {
      frameOperationId: op.id,
      stationId: room.id,
      arrival: { ...arrival, callSign: "Florian Steinheim 1/44" },
      actor: "anna",
    });
    await acceptVehicle(db, {
      frameOperationId: op.id,
      stationId: room.id,
      arrival: {
        ...arrival,
        callSign: "Florian Murr 2/11",
        contactName: null,
        contactPhone: null,
        note: null,
      },
      actor: "anna",
    });
    const [first] = await listStagingStays(db, op.id);
    await departVehicle(db, {
      stayId: first.id,
      departure: { kind: "entlassen" },
      departedAt: null,
      actor: "ben",
    });
    await closeFrameOperation(db, op.id, "chef");

    const { stagingRooms } = await loadArchiveContent(db, op.id);

    expect(stagingRooms.map((r) => r.name)).toEqual(["BR Nord", "BR Süd"]);
    expect(stagingRooms[1].stays).toEqual([]);
    expect(stagingRooms[0].stays).toMatchObject([
      {
        callSign: "Florian Steinheim 1/44",
        vehicleType: "LF 20",
        organizationalUnitName: "FF Steinheim",
        crew: { leaders: 1, subLeaders: 1, crew: 7 },
        foreign: true,
        contactName: "Gruppenführer Maier",
        contactPhone: "0170 1234567",
        note: "Pumpe defekt",
        acceptedBy: "anna",
        departure: "entlassen",
      },
      { callSign: "Florian Murr 2/11", departure: null },
    ]);
    expect(stagingRooms[0].stays[0].departedAt).toBeInstanceOf(Date);
  });

  it("holds each UHS with its Bereiche and figures, but only with the Patientenprotokoll", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const uhs = await aUhs(db, op.id, "UHS Nord");
    const device = await findPatientDevice(db, await signInUhsDevice(db, uhs));
    if (!device) throw new Error("kein Gerät");
    const ctx = testPatientContext(db);
    const record = await createRecord(ctx, device, {
      kind: "patientenprotokoll",
    });
    const sichtung = (await listUhsSections(db, op.id)).find(
      (s) => s.name === "Sichtung",
    );
    await placeRecord(ctx, device, record.id, sichtung?.id ?? "");
    await closeFrameOperation(db, op.id, "chef");

    expect((await loadArchiveContent(db, op.id)).uhs).toEqual([]);
    const [archived] = (await loadArchiveContent(db, op.id, db)).uhs;
    expect(archived).toMatchObject({ name: "UHS Nord", patients: 1 });
    expect(archived.sections).toContainEqual({
      name: "Sichtung",
      places: null,
      highest: 1,
      retired: false,
    });
    expect(archived.sections).toContainEqual({
      name: "Behandlung liegend",
      places: 4,
      highest: 0,
      retired: false,
    });
  });

  it("holds the Fahrzeugspuren", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const symbol = "7b5d3c1e-2f4a-4b6c-8d9e-0a1b2c3d4e5f";
    await recordTrackPoints(db, [
      {
        frameOperationId: op.id,
        mapSymbolId: symbol,
        traccarDeviceId: 7,
        label: "RK 83/1",
        lat: 48.9,
        lng: 9.2,
        at: new Date("2026-12-06T10:00:00Z"),
      },
    ]);
    await closeFrameOperation(db, op.id, "chef");

    const content = await loadArchiveContent(db, op.id);

    expect(content.tracks).toEqual([
      {
        mapSymbolId: symbol,
        traccarDeviceId: 7,
        label: "RK 83/1",
        points: [{ lat: 48.9, lng: 9.2, at: new Date("2026-12-06T10:00:00Z") }],
      },
    ]);
  });

  it("holds the Einteilungen, ended at the close", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const unit = await createOrganizationalUnit(
      db,
      { name: "OV Steinheim", kind: "ortsverein", abbreviation: "STM" },
      "admin",
    );
    const { id } = await createHelfer(
      db,
      {
        firstName: "Lea",
        lastName: "Lang",
        organizationalUnitId: unit.id,
        email: null,
      },
      "admin",
    );
    await assign(
      db,
      op.id,
      { userId: id, target: { place: "fuehrung" }, function: "einsatzleitung" },
      "anna",
    );
    await closeFrameOperation(db, op.id, "chef");

    expect((await loadArchiveContent(db, op.id)).assignments).toMatchObject([
      {
        displayName: "Lea Lang (STM)",
        place: "Führung",
        function: "Einsatzleitung",
        strength: "F",
        startedBy: "anna",
        endedBy: "chef",
      },
    ]);
  });

  it("merges the ETB of an Einzeleinsatz by time, with „R“ numbers for the Rahmen-ETB", async () => {
    const db = await freshDb();
    const { frameOperationId, incidentId } = await createSingleIncident(db, {
      title: "Brand Gartenhaus",
      actor: "anna",
    });
    await addIncidentEntry(db, {
      incidentId,
      content: { text: "Feuer aus", ...NO_ROUTE },
      actor: "anna",
    });
    await closeFrameOperation(db, frameOperationId, "anna");

    const content = await loadArchiveContent(db, frameOperationId);

    expect(content.kind).toBe("single");
    expect(content.incidents.map((i) => [i.label, i.journal])).toEqual([
      ["E 1", []],
    ]);
    expect(content.journal.map((e) => e.text)).toContain("Feuer aus");
    expect(content.journal[0].number).toBe("R 1");
    const times = content.journal.map((e) => e.createdAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("refuses an Rahmeneinsatz that is not closed, and one never conducted", async () => {
    const db = await freshDb();
    const active = await createFrameOperation(db, { name: "Läuft" });
    const prepared = await prepareFrameOperation(db, {
      name: "Abgesagt",
      actor: "chef",
    });
    await markFrameOperationNotConducted(db, prepared.id, "chef");

    for (const id of [active.id, prepared.id]) {
      await expect(loadArchiveContent(db, id)).rejects.toThrow(
        new ValidationError(
          "Ein Archiv gibt es nur für einen abgeschlossenen Rahmeneinsatz.",
        ),
      );
    }
  });
});

describe("loadInterimContent", () => {
  it("holds the ETB of a running Rahmeneinsatz with its Einsätze, but no technisches Einsatzprotokoll", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Läuft" });
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer km 23",
      actor: "anna",
    });
    await addIncidentEntry(db, {
      incidentId: incident.id,
      content: { text: "Patient übergeben", ...NO_ROUTE },
      actor: "bernd",
    });
    await appendEntry(db, {
      frameOperationId: op.id,
      text: "Lage ruhig",
      type: "manuell",
      author: "anna",
      route: NO_ROUTE,
    });

    const content = await loadInterimContent(db, op.id);

    expect(content.name).toBe("Läuft");
    expect(content.closedAt).toBeNull();
    expect(content.journal.map((e) => e.text)).toContain("Lage ruhig");
    expect(content.incidents).toHaveLength(1);
    expect(content.incidents[0].journal.map((e) => e.text)).toEqual([
      "Patient übergeben",
    ]);
    expect(content.log).toEqual([]);
  });

  it("refuses a Rahmeneinsatz in preparation or closed, where there is no running ETB", async () => {
    const db = await freshDb();
    const prepared = await prepareFrameOperation(db, {
      name: "Morgen",
      actor: "chef",
    });
    const closed = await createFrameOperation(db, { name: "Vorbei" });
    await closeFrameOperation(db, closed.id, "chef");

    for (const id of [prepared.id, closed.id]) {
      await expect(loadInterimContent(db, id)).rejects.toThrow(
        new ValidationError(
          "Einen Zwischenstand gibt es nur für einen laufenden Rahmeneinsatz.",
        ),
      );
    }
  });
});
