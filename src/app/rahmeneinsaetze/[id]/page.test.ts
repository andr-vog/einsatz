import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
  patientRecords: false,
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("@/server/patient-records/patient-db", () => ({
  getPatientDb: () => state.db,
  patientRecordsEnabled: () => state.patientRecords,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));

import { NO_ROUTE } from "@/journal/entry-route";
import { createArchive } from "@/server/archive/archives";
import { assignMember } from "@/server/auth/frame-operation-members";
import { findUserBySessionToken } from "@/server/auth/sessions";
import {
  createFrameOperation,
  prepareFrameOperation,
} from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { addIncidentEntry, createIncident } from "@/server/incidents/incidents";
import {
  createSingleIncident,
  expandToFrameOperation,
} from "@/server/incidents/single-incident";
import { createMapSymbol } from "@/server/mapsymbols/map-symbols";
import { createVehicle } from "@/server/masterdata/vehicles";
import { createRoomCode, redeemRoomCode } from "@/server/staging/room-devices";
import { acceptVehicle } from "@/server/staging/staging-stays";
import { createStation, linkStationSymbol } from "@/server/strength/stations";
import { assignTraccarDevice } from "@/server/traccar/traccar-assignments";
import {
  assignVehicle,
  createVehicleSymbol,
  deployVehicle,
  listFrameOperationVehicles,
} from "@/server/vehicles/frame-operation-vehicles";
import { createViewLink } from "@/server/viewlinks/view-links";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import LageansichtPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  state.patientRecords = false;
});

expectPageRequiresLogin(LageansichtPage, {
  actAs,
  props: () => ({ params: Promise.resolve({ id: randomUUID() }) }),
  refuses: ["mitarbeit"],
});

describe("Lageansicht page", () => {
  it("is the main window of the Rahmeneinsatz", async () => {
    await actAs("fuehrung");
    const op = await createFrameOperation(db, { name: "Lage" });

    const { props } = await visit(op.id);

    expect(props.windowRole).toBe("main");
  });

  it("passes the Bereitstellungsräume and marks the vehicles in them", async () => {
    await actAs("fuehrung");
    const op = await createFrameOperation(db, { name: "Lage" });
    const room = await createStation(db, {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    await acceptVehicle(db, {
      frameOperationId: op.id,
      stationId: room.id,
      arrival: {
        callSign: "Florian 1/44",
        vehicleType: "LF 20",
        organizationalUnitName: null,
        crew: { leaders: 1, subLeaders: 1, crew: 7 },
        arrivedAt: null,
        contactName: null,
        contactPhone: null,
        note: null,
      },
      actor: "anna",
    });

    const { props } = await visit(op.id);

    expect(props.staging).toMatchObject({
      rooms: [{ id: room.id, name: "BR Nord" }],
      stays: [{ callSign: "Florian 1/44", stationId: room.id }],
    });
    expect(props.vehicles).toMatchObject({
      vehicles: [{ callSign: "Florian 1/44", stagingRoomName: "BR Nord" }],
    });
  });

  it("puts the number of vehicles in the room on its Kartenzeichen and passes the link", async () => {
    await actAs("fuehrung");
    const op = await createFrameOperation(db, { name: "Lage" });
    const room = await createStation(db, {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    const symbol = await createMapSymbol(db, {
      frameOperationId: op.id,
      composition: { grundzeichen: "stelle", text: "BR N" },
      lat: 48.98,
      lng: 9.28,
    });
    await linkStationSymbol(db, {
      stationId: room.id,
      mapSymbolId: symbol.id,
      actor: "anna",
    });
    for (const callSign of ["Florian 1/44", "Florian 2/11"]) {
      await acceptVehicle(db, {
        frameOperationId: op.id,
        stationId: room.id,
        arrival: {
          callSign,
          vehicleType: "LF 20",
          organizationalUnitName: null,
          crew: { leaders: 0, subLeaders: 1, crew: 5 },
          arrivedAt: null,
          contactName: null,
          contactPhone: null,
          note: null,
        },
        actor: "anna",
      });
    }

    const { props } = await visit(op.id);

    expect(props.symbols).toEqual([
      expect.objectContaining({
        id: symbol.id,
        stagingRoom: { name: "BR Nord", vehicles: 2 },
      }),
    ]);
    expect(props.stations).toEqual([
      expect.objectContaining({ id: room.id, mapSymbolId: symbol.id }),
    ]);
    expect(props.onLinkStationSymbol).toBeTypeOf("function");
  });

  it("puts the Belegung of an UHS on its card and its Kartenzeichen", async () => {
    state.patientRecords = true;
    await actAs("fuehrung");
    const op = await createFrameOperation(db, { name: "Lage" });
    const uhs = await createStation(db, {
      frameOperationId: op.id,
      name: "UHS Nord",
      kind: "uhs",
      author: "anna",
    });
    const symbol = await createMapSymbol(db, {
      frameOperationId: op.id,
      composition: { grundzeichen: "stelle" },
      lat: 48.98,
      lng: 9.28,
    });
    await linkStationSymbol(db, {
      stationId: uhs.id,
      mapSymbolId: symbol.id,
      actor: "anna",
    });

    const { props } = await visit(op.id);

    // Die Vorlage gibt „Behandlung liegend“ 4 und „sitzend“ 6 Plätze.
    expect(props.symbols).toEqual([
      expect.objectContaining({
        id: symbol.id,
        uhs: { name: "UHS Nord", detail: "keine Patienten · 10 Plätze frei" },
      }),
    ]);
    expect(props.stations).toEqual([
      expect.objectContaining({
        id: uhs.id,
        uhs: expect.objectContaining({ patients: 0, entrance: 0 }),
        boardHref: `/rahmeneinsaetze/${op.id}/patienten`,
      }),
    ]);
  });

  it("shows no Belegung without Patientenprotokoll", async () => {
    await actAs("fuehrung");
    const op = await createFrameOperation(db, { name: "Lage" });
    await createStation(db, {
      frameOperationId: op.id,
      name: "UHS Nord",
      kind: "uhs",
      author: "anna",
    });

    const { props } = await visit(op.id);

    expect(props.stations).toEqual([
      expect.objectContaining({ uhs: undefined, boardHref: undefined }),
    ]);
  });

  it("hands the Raumgeräte only to the Führung", async () => {
    const op = await createFrameOperation(db, { name: "Lage" });
    const room = await createStation(db, {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    const { code } = await createRoomCode(db, {
      stationId: room.id,
      actor: "chef",
    });
    await redeemRoomCode(db, { code });

    await actAs("fuehrung");
    const lead = (await visit(op.id)).props;
    expect(lead.roomDevices).toEqual([
      expect.objectContaining({ stationId: room.id, number: 1 }),
    ]);
    expect(lead.onCreateRoomCode).toBeTypeOf("function");

    await actAs("mitarbeit");
    const me = await findUserBySessionToken(db, state.token as string);
    await assignMember(db, op.id, me?.id ?? "", "anna");
    const staff = (await visit(op.id)).props;
    expect(staff.onCreateRoomCode).toBeUndefined();
    expect(staff.roomDevices).toBeUndefined();
  });

  it("passes no Bereitstellung without a Bereitstellungsraum", async () => {
    await actAs("fuehrung");
    const op = await createFrameOperation(db, { name: "Lage" });

    expect((await visit(op.id)).props.staging).toBeUndefined();
  });

  it("is not found for an id that is not a UUID", async () => {
    await actAs("fuehrung");

    await expect(
      LageansichtPage({ params: Promise.resolve({ id: "marker-icon.png" }) }),
    ).rejects.toMatchObject({ notFound: true });
  });

  it("shows Führung the Ansichtslinks and the Zuweisung", async () => {
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    await createViewLink(db, { frameOperationId: op.id, label: "Leitstelle" });
    await actAs("fuehrung");

    const { props } = await visit(op.id);

    expect(props.canShare).toBe(true);
    expect(props.viewLinks).toHaveLength(1);
    expect(props.members).toMatchObject({
      members: [],
      assignable: [],
      readOnly: false,
    });
  });

  it("shows the Zuweisungen of a closed Rahmeneinsatz read only", async () => {
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    await db.query(
      "UPDATE frame_operations SET status = 'closed' WHERE id = $1",
      [op.id],
    );
    await actAs("fuehrung");

    const { props } = await visit(op.id);

    expect(props.members).toMatchObject({ readOnly: true });
    expect(props.canShare).toBe(false);
    expect(props.archiveUrl).toBeNull();
    expect(props.interimPdfUrl).toBeNull();
  });

  it("links the ETB of a running Rahmeneinsatz as a PDF, not of one in preparation", async () => {
    const op = await createFrameOperation(db, { name: "Lage" });
    const prepared = await prepareFrameOperation(db, {
      name: "Morgen",
      actor: "chef",
    });
    await actAs("fuehrung");

    expect((await visit(op.id)).props.interimPdfUrl).toBe(
      `/rahmeneinsaetze/${op.id}/zwischenstand`,
    );
    expect((await visit(prepared.id)).props.interimPdfUrl).toBeNull();
  });

  it("links the archive of a closed Rahmeneinsatz once there is one", async () => {
    const op = await createFrameOperation(db, { name: "Lage" });
    await closeFrameOperation(db, op.id, "chef");
    await createArchive(db, op.id, "chef");
    await actAs("fuehrung");

    const { props } = await visit(op.id);

    expect(props.archiveUrl).toBe(`/rahmeneinsaetze/${op.id}/archiv`);
  });

  it("offers What3Words in the Standortanzeige only with W3W_API_KEY, never the key itself", async () => {
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    await actAs("fuehrung");
    const services = async () =>
      (await visit(op.id)).props.locationServices as {
        what3words: unknown;
        nearestAddress: unknown;
      };

    vi.stubEnv("W3W_API_KEY", "");
    expect((await services()).what3words).toBeNull();
    expect((await services()).nearestAddress).toBeTypeOf("function");

    vi.stubEnv("W3W_API_KEY", "SECRET42");
    const withKey = await services();
    expect(withKey.what3words).toMatchObject({
      wordsAt: expect.any(Function),
      positionOf: expect.any(Function),
    });
    expect(JSON.stringify((await visit(op.id)).props)).not.toContain(
      "SECRET42",
    );
    vi.unstubAllEnvs();
  });

  it("lets an assigned Mitarbeit in, without Ansichtslinks, Traccar, Zuweisung or technisches Protokoll", async () => {
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    await createViewLink(db, { frameOperationId: op.id, label: "Leitstelle" });
    const symbol = await createMapSymbol(db, {
      frameOperationId: op.id,
      composition: { grundzeichen: "stelle", text: "RTW" },
      lat: 48.98,
      lng: 9.28,
    });
    await assignTraccarDevice(
      db,
      op.id,
      symbol.id,
      { id: 4711, name: "Tracker RTW" },
      "anna",
    );
    await actAs("mitarbeit");
    const me = await findUserBySessionToken(db, state.token as string);
    await assignMember(db, op.id, me!.id, "anna");

    const { props } = await visit(op.id);

    expect(props).toMatchObject({
      canShare: false,
      viewLinks: [],
      members: null,
      traccar: null,
      frameOperationLog: null,
      symbols: [
        expect.objectContaining({ id: symbol.id, traccarDeviceId: null }),
      ],
    });
    expect(JSON.stringify(props)).not.toContain("Tracker RTW");
  });

  it("gives the Führung the technisches Protokoll and the Traccar device of a Kartenzeichen", async () => {
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    const symbol = await createMapSymbol(db, {
      frameOperationId: op.id,
      composition: { grundzeichen: "stelle", text: "RTW" },
      lat: 48.98,
      lng: 9.28,
    });
    await assignTraccarDevice(
      db,
      op.id,
      symbol.id,
      { id: 4711, name: "Tracker RTW" },
      "anna",
    );
    await actAs("fuehrung");

    const { props } = await visit(op.id);

    expect(props.symbols).toEqual([
      expect.objectContaining({ id: symbol.id, traccarDeviceId: 4711 }),
    ]);
    expect(JSON.stringify(props.frameOperationLog)).toContain("Tracker RTW");
  });
});

describe("the Lageansicht page of a Rahmeneinsatz in Vorbereitung", () => {
  const planned = () =>
    insertFrameOperation(db, {
      name: "Weihnachtsmarkt",
      description: null,
      status: "planned",
      plannedStart: new Date("2026-12-05T07:00:00Z"),
    });

  it("shows Führung the status, the geplanter Beginn and „Dienst eröffnen“, and lets it deploy and assign", async () => {
    const op = await planned();
    await actAs("fuehrung");

    const { props } = await visit(op.id);

    expect(props).toMatchObject({
      status: "planned",
      plannedStart: "2026-12-05T07:00:00.000Z",
      notConducted: false,
      onOpenService: expect.any(Function),
      onChangePlannedStart: expect.any(Function),
      members: { readOnly: false },
      vehicles: { deployable: [] },
    });
  });

  it("offers an assigned Mitarbeit no „Dienst eröffnen“", async () => {
    const op = await planned();
    await actAs("mitarbeit");
    const me = await findUserBySessionToken(db, state.token as string);
    await assignMember(db, op.id, me!.id, "anna");

    const { props } = await visit(op.id);

    expect(props).toMatchObject({
      status: "planned",
      onOpenService: null,
      onChangePlannedStart: null,
    });
  });

  it("offers no „Dienst eröffnen“ once the Dienst is open", async () => {
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    await actAs("fuehrung");

    const { props } = await visit(op.id);

    expect(props.onOpenService).toBeNull();
    expect(props.onChangePlannedStart).toBeNull();
  });
});

type Shown = { id: string; number: number; numberLabel?: string; text: string };
/** Die Nummer, die das ETB anzeigt. */
const shown = (e: Shown) => e.numberLabel ?? String(e.number);

describe("the Lageansicht page of an Einzeleinsatz", () => {
  it("shows one ETB of the Rahmen-ETB and that of E 1, and offers Führung the expansion", async () => {
    const { frameOperationId } = await createSingleIncident(db, {
      title: "Brand",
      freeText: "Rauch sichtbar",
      actor: "chef",
    });
    await actAs("fuehrung");

    const { props } = await visit(frameOperationId);

    expect(props).toMatchObject({
      single: true,
      onExpand: expect.any(Function),
    });
    expect(
      (props.journalEntries as Shown[]).map((e) => [shown(e), e.text]),
    ).toEqual([
      ["R 1", "Einsatz eröffnet: Brand"],
      ["1", "Rauch sichtbar"],
    ]);
  });

  it("shows every entry with the same number before and after the expansion", async () => {
    const { frameOperationId, incidentId } = await createSingleIncident(db, {
      title: "Brand",
      freeText: "Rauch sichtbar",
      actor: "chef",
    });
    await addIncidentEntry(db, {
      incidentId,
      content: { ...NO_ROUTE, text: "Feuer aus" },
      actor: "chef",
    });
    await actAs("fuehrung");
    const numbers = (entries: Shown[]) =>
      Object.fromEntries(entries.map((e) => [e.id, shown(e)]));

    const before = numbers(
      (await visit(frameOperationId)).props.journalEntries as Shown[],
    );
    await expandToFrameOperation(db, frameOperationId, "chef");
    const { props } = await visit(frameOperationId);
    const after = {
      ...numbers(props.journalEntries as Shown[]),
      ...numbers(
        (props.incidents as { incidents: { entries: Shown[] }[] }).incidents[0]
          .entries,
      ),
    };

    expect(Object.values(before)).toEqual(["R 1", "1", "2"]);
    expect(after).toMatchObject(before);
    expect(Object.values(after)).toContain("R 2");
  });

  it("offers an assigned Mitarbeit no expansion", async () => {
    const { frameOperationId } = await createSingleIncident(db, {
      title: "Brand",
      actor: "chef",
    });
    await actAs("mitarbeit");
    const me = await findUserBySessionToken(db, state.token as string);
    await assignMember(db, frameOperationId, me!.id, "anna");

    const { props } = await visit(frameOperationId);

    expect(props).toMatchObject({ single: true, onExpand: null });
  });

  it("keeps the numbers whatever the entry of the expansion says", async () => {
    const { frameOperationId } = await createSingleIncident(db, {
      title: "Brand",
      actor: "chef",
    });
    await expandToFrameOperation(db, frameOperationId, "chef");
    await actAs("fuehrung");
    const shownNumbers = async () =>
      ((await visit(frameOperationId)).props.journalEntries as Shown[]).map(
        shown,
      );
    const before = await shownNumbers();

    // Die Art eines ETB-Eintrags ändert nur der Test, am Schutz-Trigger vorbei.
    await db.transaction(async (tx) => {
      await tx.query("SET LOCAL session_replication_role = replica");
      await tx.query(
        `UPDATE journal_entries SET text = 'Erweitert', type = 'manuell'
          WHERE frame_operation_id = $1 AND type = 'rahmeneinsatz-erweitert'`,
        [frameOperationId],
      );
    });

    expect(before).toEqual(["R 1", "R 2"]);
    expect(await shownNumbers()).toEqual(before);
  });

  it("is a Rahmeneinsatz page again once expanded", async () => {
    const { frameOperationId } = await createSingleIncident(db, {
      title: "Brand",
      actor: "chef",
    });
    await expandToFrameOperation(db, frameOperationId, "chef");
    await actAs("fuehrung");

    const { props } = await visit(frameOperationId);

    expect(props).toMatchObject({ single: false, onExpand: null });
  });
});

describe("the vehicles on the Lageansicht page", () => {
  async function withVehicles() {
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    const deployed = await createVehicle(db, vehicle("RK 83/1"), "chef");
    await createVehicle(db, vehicle("RK 85/1"), "chef");
    await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: deployed.id,
      actor: "anna",
    });
    return op;
  }
  const vehicle = (callSign: string) => ({
    callSign,
    vehicleType: "RTW" as const,
    organizationalUnitId: null,
    defaultCrew: { leaders: 0, subLeaders: 1, crew: 2 },
    composition: null,
    traccarDevice: null,
  });
  const vehiclesOf = (props: Record<string, unknown>) =>
    props.vehicles as {
      vehicles: { callSign: string; status: number }[];
      deployable: { callSign: string }[] | null;
      canLead: boolean;
    };

  it("shows Führung the deployed vehicles and the ones still to deploy", async () => {
    const op = await withVehicles();
    await actAs("fuehrung");

    const { props } = await visit(op.id);

    expect(vehiclesOf(props)).toMatchObject({
      vehicles: [{ callSign: "RK 83/1", status: 2 }],
      deployable: [{ callSign: "RK 85/1" }],
      canLead: true,
    });
  });

  it("shows Mitarbeit the deployed vehicles, but nothing to deploy", async () => {
    const op = await withVehicles();
    await actAs("mitarbeit");
    const me = await findUserBySessionToken(db, state.token as string);
    await assignMember(db, op.id, me!.id, "anna");

    const { props } = await visit(op.id);

    expect(vehiclesOf(props)).toMatchObject({
      vehicles: [{ callSign: "RK 83/1" }],
      deployable: null,
      canLead: false,
    });
  });

  it("puts a linked vehicle's status on its Kartenzeichen", async () => {
    const op = await withVehicles();
    const [deployed] = await listFrameOperationVehicles(db, op.id);
    await createVehicleSymbol(db, {
      id: deployed.id,
      lat: 50,
      lng: 8,
      actor: "a",
    });
    await actAs("fuehrung");

    const { props } = await visit(op.id);

    expect(props.symbols).toEqual([
      expect.objectContaining({ vehicle: { status: 2, speechRequest: null } }),
    ]);
  });

  it("puts its Einsatz on an Einsatzstelle", async () => {
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    await createIncident(db, {
      frameOperationId: op.id,
      title: "Verletzter Läufer",
      site: { lat: 50, lng: 8 },
      actor: "anna",
    });
    await actAs("fuehrung");

    const { props } = await visit(op.id);

    expect(props.symbols).toEqual([
      expect.objectContaining({
        incident: {
          number: 1,
          title: "Verletzter Läufer",
          callSigns: [],
          assigned: false,
          closed: false,
          ownsSite: true,
          single: false,
        },
      }),
    ]);
  });

  it("hands the Einsätze over with their own ETB and the vehicles assigned to them", async () => {
    const op = await withVehicles();
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Verletzter Läufer",
      freeText: "Gestürzt",
      actor: "anna",
    });
    const [deployed] = await listFrameOperationVehicles(db, op.id);
    await assignVehicle(db, {
      id: deployed.id,
      incidentId: incident.id,
      actor: "a",
    });
    await actAs("fuehrung");

    const { props } = await visit(op.id);

    const incidents = props.incidents as {
      incidents: {
        number: number;
        closed: boolean;
        entries: { text: string }[];
      }[];
      canLead: boolean;
    };
    expect(incidents.canLead).toBe(true);
    expect(incidents.incidents).toEqual([
      expect.objectContaining({
        number: 1,
        closed: false,
        entries: [expect.objectContaining({ text: "Gestürzt" })],
      }),
    ]);
    expect(vehiclesOf(props).vehicles).toEqual([
      expect.objectContaining({ callSign: "RK 83/1", incidentId: incident.id }),
    ]);
    expect(
      (props.journalEntries as { text: string }[]).map((e) => e.text),
    ).not.toContain("Gestürzt");
  });

  it("offers nothing to deploy in a closed Rahmeneinsatz", async () => {
    const op = await withVehicles();
    await db.query(
      "UPDATE frame_operations SET status = 'closed' WHERE id = $1",
      [op.id],
    );
    await actAs("fuehrung");

    const { props } = await visit(op.id);

    expect(vehiclesOf(props).deployable).toBeNull();
  });
});

async function visit(id: string) {
  return (await LageansichtPage({ params: Promise.resolve({ id }) })) as {
    props: Record<string, unknown> & { viewLinks: unknown[] };
  };
}
