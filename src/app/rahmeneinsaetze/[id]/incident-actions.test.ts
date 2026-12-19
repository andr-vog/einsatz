import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

// IO-/Trust-Grenzen faken, damit die echte Action-Logik unverändert läuft.
const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
    set: () => {},
    delete: () => {},
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { createArchive, getArchiveInfo } from "@/server/archive/archives";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import {
  insertFrameOperation,
  NO_INCIDENTS_WHILE_PLANNED,
} from "@/server/frame-operations/frame-operations";
import {
  closeIncident,
  createIncident,
  getIncident,
  listIncidents,
} from "@/server/incidents/incidents";
import { listEntries, listIncidentEntries } from "@/server/journal/journal";
import { listMapSymbols } from "@/server/mapsymbols/map-symbols";
import { createSection } from "@/server/sections/sections";
import { createStation } from "@/server/strength/stations";
import { listHandedIncidents } from "@/server/uhs/uhs-handovers";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import { NOT_A_UUID, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { liveEventsFor } from "@/test/live-events";
import { assignAsAssistant, signIn, signInAs } from "@/test/sign-in";
import * as actions from "./incident-actions";

const {
  addIncidentEntryAction,
  closeIncidentAction,
  createIncidentAction,
  reopenIncidentAction,
  updateIncidentAction,
} = actions;

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous" ? undefined : await signIn(state.db as Db, caller);
};
const db = () => state.db as Db;

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
});

const INPUT = {
  title: "Verletzter Läufer km 23",
  keyword: null,
  address: null,
  reporter: null,
  reportedAt: null,
};
const ENTRY = {
  text: "RTW vor Ort",
  sender: null,
  recipient: null,
  channel: null,
};
const UNKNOWN = "00000000-0000-0000-0000-000000000099";

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: ["reopenIncidentAction"],
});

expectBadCallsRejected(
  actions,
  {
    createIncidentAction: [
      rejects("a blank title", "Die Bezeichnung darf nicht leer sein.", (f) =>
        createIncidentAction(f.frameOperationId, {
          ...INPUT,
          title: " ",
          site: null,
          freeText: null,
        }),
      ),
      rejects(
        "a reporting time in the future",
        "Der Meldezeitpunkt liegt in der Zukunft.",
        (f) =>
          createIncidentAction(f.frameOperationId, {
            ...INPUT,
            reportedAt: new Date(Date.now() + 3_600_000).toISOString(),
            site: null,
            freeText: null,
          }),
      ),
      rejects(
        "an unknown Kartenzeichen",
        "Kartenzeichen nicht gefunden.",
        (f) =>
          createIncidentAction(f.frameOperationId, {
            ...INPUT,
            site: { mapSymbolId: UNKNOWN },
            freeText: null,
          }),
      ),
      rejects("a latitude of 91", "Ungültige Koordinaten.", (f) =>
        createIncidentAction(f.frameOperationId, {
          ...INPUT,
          site: { lat: 91, lng: 8 },
          freeText: null,
        }),
      ),
      rejects(
        "an Einsatzstelle that is a text",
        "Ungültige Einsatzstelle.",
        (f) =>
          createIncidentAction(f.frameOperationId, {
            ...INPUT,
            site: "Mitte" as never,
            freeText: null,
          }),
      ),
      rejects("a free text that is a number", "Ungültiger Freitext.", (f) =>
        createIncidentAction(f.frameOperationId, {
          ...INPUT,
          site: null,
          freeText: 7 as never,
        }),
      ),
      rejects("an unknown Abschnitt", "Abschnitt nicht gefunden.", (f) =>
        createIncidentAction(f.frameOperationId, {
          ...INPUT,
          site: null,
          sectionId: UNKNOWN,
          freeText: null,
        }),
      ),
      rejects("an Abschnitt that is false", "Ungültige ID.", (f) =>
        createIncidentAction(f.frameOperationId, {
          ...INPUT,
          site: null,
          sectionId: false as never,
          freeText: null,
        }),
      ),
      rejects("no details", "Ungültige Angaben zum Einsatz.", (f) =>
        createIncidentAction(f.frameOperationId, null as never),
      ),
    ],
    updateIncidentAction: [
      rejects("an unknown Einsatz", "Einsatz nicht gefunden.", () =>
        updateIncidentAction(UNKNOWN, INPUT),
      ),
      rejects("a blank title", "Die Bezeichnung darf nicht leer sein.", (f) =>
        updateIncidentAction(f.incidentId, { ...INPUT, title: "" }),
      ),
      rejects(
        "an unknown Kartenzeichen",
        "Kartenzeichen nicht gefunden.",
        (f) =>
          updateIncidentAction(f.incidentId, {
            ...INPUT,
            mapSymbolId: UNKNOWN,
          }),
      ),
      rejects("an unknown Abschnitt", "Abschnitt nicht gefunden.", (f) =>
        updateIncidentAction(f.incidentId, { ...INPUT, sectionId: UNKNOWN }),
      ),
      rejects("an Abschnitt that is a number", "Ungültige ID.", (f) =>
        updateIncidentAction(f.incidentId, { sectionId: 0 as never }),
      ),
      rejects("an Einsatzstelle that is false", "Ungültige ID.", (f) =>
        updateIncidentAction(f.incidentId, { mapSymbolId: false as never }),
      ),
      rejects("a position beyond 90°", "Ungültige Koordinaten.", (f) =>
        updateIncidentAction(f.incidentId, {
          sitePosition: { lat: 91, lng: 0 },
        }),
      ),
      rejects(
        "a position and a Kartenzeichen at once",
        "Ungültige Einsatzstelle.",
        (f) =>
          updateIncidentAction(f.incidentId, {
            sitePosition: { lat: 53.5, lng: 9.9 },
            mapSymbolId: null,
          }),
      ),
    ],
    closeIncidentAction: [
      rejects("a non-UUID ID", "Einsatz nicht gefunden.", () =>
        closeIncidentAction(NOT_A_UUID),
      ),
      rejects("an unknown UHS", "Stelle nicht gefunden.", (f) =>
        closeIncidentAction(f.incidentId, randomUUID()),
      ),
    ],
    reopenIncidentAction: [
      rejects("an open Einsatz", "Einsatz 1 ist nicht abgeschlossen.", (f) =>
        reopenIncidentAction(f.incidentId),
      ),
    ],
    addIncidentEntryAction: [
      rejects("a blank text", "Der Text darf nicht leer sein.", (f) =>
        addIncidentEntryAction(f.incidentId, { ...ENTRY, text: " " }),
      ),
      rejects("an unknown Einsatz", "Einsatz nicht gefunden.", () =>
        addIncidentEntryAction(UNKNOWN, ENTRY),
      ),
      rejects("a non-UUID device key", "Ungültige ID.", (f) =>
        addIncidentEntryAction(f.incidentId, ENTRY, {
          id: "op-1",
          recordedAt: null,
          author: "x",
        }),
      ),
    ],
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  {
    createIncidentAction: {
      error: "Kartenzeichen nicht gefunden.",
      call: (a, b) =>
        createIncidentAction(b, {
          ...INPUT,
          site: { mapSymbolId: a.symbolId },
          freeText: null,
        }),
    },
    updateIncidentAction: "takes no Rahmeneinsatz-ID",
    closeIncidentAction: "takes no Rahmeneinsatz-ID",
    reopenIncidentAction: "takes no Rahmeneinsatz-ID",
    addIncidentEntryAction: "takes no Rahmeneinsatz-ID",
  },
  { db, actAs },
);

describe("incident actions", () => {
  it("open, change, write to and close an Einsatz in the name of the user, telling the open views", async () => {
    state.token = await signInAs(db(), "carla", "fuehrungsassistenz");
    const op = await insertFrameOperation(db(), {
      name: "Marathon",
      description: null,
    });
    const [carla] = (
      await db().query<{ id: string }>(
        "SELECT id FROM users WHERE username = 'carla'",
      )
    ).rows;
    await assignAsAssistant(db(), op.id, carla.id);

    const { result, events } = await liveEventsFor(op.id, () =>
      createIncidentAction(op.id, {
        ...INPUT,
        keyword: "RD 1",
        site: { lat: 53.55, lng: 10 },
        freeText: "Gestürzt",
      }),
    );
    expect(result).toEqual({});
    expect(events).toBe(1);
    const [incident] = await listIncidents(db(), op.id);
    expect(incident).toMatchObject({
      number: 1,
      keyword: "RD 1",
      openedBy: "Hanna Helfer",
    });
    expect(incident.mapSymbolId).not.toBeNull();

    expect(
      await updateIncidentAction(incident.id, { ...INPUT, keyword: "RD 2" }),
    ).toEqual({});
    expect(await addIncidentEntryAction(incident.id, ENTRY)).toEqual({});
    const offline = {
      id: randomUUID(),
      recordedAt: new Date(Date.now() - 60_000).toISOString(),
      author: "Hanna Helfer",
    };
    expect(await addIncidentEntryAction(incident.id, ENTRY, offline)).toEqual(
      {},
    );
    expect(await addIncidentEntryAction(incident.id, ENTRY, offline)).toEqual(
      {},
    );
    expect(
      (await listIncidentEntries(db(), incident.id)).map((e) => [
        e.text,
        e.author,
        e.recordedAt?.toISOString() ?? null,
      ]),
    ).toEqual([
      ["Gestürzt", "Hanna Helfer", null],
      ["RTW vor Ort", "Hanna Helfer", null],
      ["RTW vor Ort", "Hanna Helfer", offline.recordedAt],
    ]);
    expect(await closeIncidentAction(incident.id)).toEqual({});
    expect(await getIncident(db(), incident.id)).toMatchObject({
      keyword: "RD 2",
      status: "closed",
      closedBy: "Hanna Helfer",
    });
  });

  it("closes an Einsatz with „an UHS übergeben“, which the UHS then sees", async () => {
    await actAs("fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Stadtlauf",
      description: null,
    });
    const uhs = await createStation(db(), {
      frameOperationId: op.id,
      name: "UHS 1",
      kind: "uhs",
      author: "anna",
    });
    const incident = await createIncident(db(), {
      frameOperationId: op.id,
      title: "Läufer km 23",
      actor: "anna",
    });

    expect(await closeIncidentAction(incident.id, uhs.id)).toEqual({});

    expect(await listHandedIncidents(db(), op.id, uhs.id)).toMatchObject([
      { id: incident.id, label: "E 1", title: "Läufer km 23" },
    ]);
    expect((await listEntries(db(), op.id)).map((e) => e.text)).toContain(
      "Einsatz 1 an UHS 1 übergeben und abgeschlossen: Läufer km 23",
    );
  });

  it("puts the Einsatzstelle at a position when editing (also a Führungsassistenz)", async () => {
    await actAs("fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Marathon",
      description: null,
    });
    state.token = await signInAs(db(), "carla", "fuehrungsassistenz");
    const [carla] = (
      await db().query<{ id: string }>(
        "SELECT id FROM users WHERE username = 'carla'",
      )
    ).rows;
    await assignAsAssistant(db(), op.id, carla.id);
    expect(
      await createIncidentAction(op.id, {
        ...INPUT,
        site: null,
        freeText: null,
      }),
    ).toEqual({});
    const [incident] = await listIncidents(db(), op.id);

    expect(
      await updateIncidentAction(incident.id, {
        address: "Plan 1, 20095 Hamburg (///gefüllt.kleiner.nachmittag)",
        sitePosition: { lat: 53.55108, lng: 9.993684 },
      }),
    ).toEqual({});

    const updated = await getIncident(db(), incident.id);
    expect(updated).toMatchObject({
      address: "Plan 1, 20095 Hamburg (///gefüllt.kleiner.nachmittag)",
      ownsSite: true,
    });
    expect(await listMapSymbols(db(), op.id)).toMatchObject([
      { id: updated?.mapSymbolId, lat: 53.55108, lng: 9.993684 },
    ]);
  });

  it("puts an Einsatz into an Abschnitt of its own Rahmeneinsatz only", async () => {
    await actAs("fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Marathon",
      description: null,
    });
    const other = await insertFrameOperation(db(), {
      name: "Triathlon",
      description: null,
    });
    const nord = await createSection(db(), {
      frameOperationId: op.id,
      name: "Nord",
      actor: "anna",
    });
    const foreign = await createSection(db(), {
      frameOperationId: other.id,
      name: "Nord",
      actor: "anna",
    });

    expect(
      await createIncidentAction(op.id, {
        ...INPUT,
        site: null,
        sectionId: foreign.id,
        freeText: null,
      }),
    ).toEqual({ error: "Abschnitt nicht gefunden." });
    expect(
      await createIncidentAction(op.id, {
        ...INPUT,
        site: null,
        sectionId: nord.id,
        freeText: null,
      }),
    ).toEqual({});
    const [incident] = await listIncidents(db(), op.id);
    expect(incident.sectionId).toBe(nord.id);

    expect(
      await updateIncidentAction(incident.id, {
        ...INPUT,
        sectionId: foreign.id,
      }),
    ).toEqual({ error: "Abschnitt nicht gefunden." });
    expect(
      await updateIncidentAction(incident.id, { ...INPUT, sectionId: null }),
    ).toEqual({});
    expect((await getIncident(db(), incident.id))?.sectionId).toBeNull();
  });

  it("changes only the given details and takes an empty Abschnitt as none", async () => {
    await actAs("fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Marathon",
      description: null,
    });
    const nord = await createSection(db(), {
      frameOperationId: op.id,
      name: "Nord",
      actor: "anna",
    });
    expect(
      await createIncidentAction(op.id, {
        ...INPUT,
        address: "Hauptstraße 23",
        site: null,
        sectionId: "",
        freeText: null,
      }),
    ).toEqual({});
    const [incident] = await listIncidents(db(), op.id);
    expect(incident.sectionId).toBeNull();

    expect(
      await updateIncidentAction(incident.id, {
        keyword: "RD 2",
        sectionId: nord.id,
      }),
    ).toEqual({});
    expect(await getIncident(db(), incident.id)).toMatchObject({
      title: INPUT.title,
      keyword: "RD 2",
      address: "Hauptstraße 23",
      sectionId: nord.id,
    });
    expect(await updateIncidentAction(incident.id, { sectionId: "" })).toEqual(
      {},
    );
    expect((await getIncident(db(), incident.id))?.sectionId).toBeNull();
  });

  it("lets only Führung and Admin reopen an Einsatz", async () => {
    const op = await insertFrameOperation(db(), {
      name: "Marathon",
      description: null,
    });
    const incident = await createIncident(db(), {
      frameOperationId: op.id,
      title: "Läufer",
      actor: "anna",
    });
    await closeIncident(db(), { id: incident.id, actor: "anna" });

    state.token = await signInAs(db(), "carla", "fuehrungsassistenz");
    const [carla] = (
      await db().query<{ id: string }>(
        "SELECT id FROM users WHERE username = 'carla'",
      )
    ).rows;
    await assignAsAssistant(db(), op.id, carla.id);
    await expect(reopenIncidentAction(incident.id)).rejects.toMatchObject({
      redirectTo: "/uebersicht",
    });

    state.token = await signInAs(db(), "chef", "fuehrung");
    expect(await reopenIncidentAction(incident.id)).toEqual({});
    expect((await listEntries(db(), op.id)).at(-1)).toMatchObject({
      text: "Einsatz 1 wieder geöffnet: Läufer",
      author: "chef",
    });
  });

  it("refuses a Führungsassistenz an Einsatz of another Rahmeneinsatz", async () => {
    const op = await insertFrameOperation(db(), {
      name: "Marathon",
      description: null,
    });
    const incident = await createIncident(db(), {
      frameOperationId: op.id,
      title: "Läufer",
      actor: "anna",
    });
    await actAs("fuehrungsassistenz");

    for (const call of [
      () => updateIncidentAction(incident.id, INPUT),
      () => addIncidentEntryAction(incident.id, ENTRY),
      () => closeIncidentAction(incident.id),
    ]) {
      await expect(call()).rejects.toMatchObject({
        redirectTo: "/uebersicht",
      });
    }
    expect((await getIncident(db(), incident.id))?.status).toBe("open");
  });

  it("lets only Führung drop an own Einsatzstelle that follows a Traccar device", async () => {
    const op = await insertFrameOperation(db(), {
      name: "Marathon",
      description: null,
    });
    const incident = await createIncident(db(), {
      frameOperationId: op.id,
      title: "Läufer",
      site: { lat: 50, lng: 8 },
      actor: "anna",
    });
    await db().query(
      "UPDATE map_symbols SET traccar_device_id = 7 WHERE id = $1",
      [incident.mapSymbolId],
    );
    const input = { ...INPUT, title: "Läufer", mapSymbolId: null };

    state.token = await signInAs(db(), "carla", "fuehrungsassistenz");
    const [carla] = (
      await db().query<{ id: string }>(
        "SELECT id FROM users WHERE username = 'carla'",
      )
    ).rows;
    await assignAsAssistant(db(), op.id, carla.id);
    expect(await updateIncidentAction(incident.id, input)).toEqual({
      error:
        "Ein Kartenzeichen mit Traccar-Gerät dürfen nur Führung und Admin löschen.",
    });

    state.token = await signInAs(db(), "chef", "fuehrung");
    expect(await updateIncidentAction(incident.id, input)).toEqual({});
    expect((await getIncident(db(), incident.id))?.mapSymbolId).toBeNull();
  });

  it("takes an entry recorded offline before the close into the Einsatz-ETB, and archives again", async () => {
    state.token = await signInAs(db(), "chef", "fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Marathon",
      description: null,
    });
    const incident = await createIncident(db(), {
      frameOperationId: op.id,
      title: "Läufer",
      actor: "chef",
    });
    const recordedAt = new Date();
    await closeFrameOperation(db(), op.id, "chef");
    await createArchive(db(), op.id, "chef");

    expect(
      await addIncidentEntryAction(incident.id, ENTRY, {
        id: randomUUID(),
        recordedAt: recordedAt.toISOString(),
        author: "chef",
      }),
    ).toEqual({});

    expect((await listIncidentEntries(db(), incident.id)).at(-1)).toMatchObject(
      { author: "chef", afterClose: true },
    );
    expect(await getArchiveInfo(db(), op.id)).toMatchObject({ version: 2 });
  });
});

describe("createIncidentAction in a Rahmeneinsatz in Vorbereitung", () => {
  it("is refused, writing nothing", async () => {
    await actAs("fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Weihnachtsmarkt",
      description: null,
      status: "planned",
    });

    expect(
      await createIncidentAction(op.id, {
        ...INPUT,
        site: null,
        sectionId: null,
        freeText: null,
      }),
    ).toEqual({ error: NO_INCIDENTS_WHILE_PLANNED });
    expect(await listIncidents(db(), op.id)).toEqual([]);
    expect(await listEntries(db(), op.id)).toEqual([]);
  });
});
