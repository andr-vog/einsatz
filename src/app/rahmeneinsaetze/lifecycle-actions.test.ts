import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  keys: undefined as unknown,
  patients: false,
  token: undefined as string | undefined,
  revalidatedPaths: [] as string[],
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("@/server/patient-records/patient-db", () => ({
  getPatientDb: () => state.db,
  patientRecordsEnabled: () => state.patients,
}));
vi.mock("@/server/patient-records/key-store", async (original) => ({
  ...(await original<object>()),
  patientKeyStore: () => state.keys,
}));
// Der Mailserver: nimmt an, was die Tests ihm geben, und merkt es sich.
const smtp = vi.hoisted(() => ({
  sent: [] as Record<string, unknown>[],
  refuse: null as Error | null,
}));
vi.mock("nodemailer", () => ({
  createTransport: () => ({
    sendMail: async (message: Record<string, unknown>) => {
      if (smtp.refuse) throw smtp.refuse;
      smtp.sent.push(message);
    },
    close: () => {},
  }),
}));
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => state.revalidatedPaths.push(path),
}));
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
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") {
      throw error;
    }
  },
}));

import * as archivePdf from "@/server/archive/archive-pdf";
import {
  ARCHIVE_FAILED,
  getArchiveInfo,
  RECORD_ARCHIVES_FAILED,
} from "@/server/archive/archives";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import {
  createFrameOperation,
  prepareFrameOperation,
} from "@/server/frame-operations/create-frame-operation";
import {
  closeFrameOperation,
  START_CONFLICTS_CHANGED,
} from "@/server/frame-operations/frame-operation-lifecycle";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";
import { storeOverlayImage } from "@/server/image-overlays/image-storage";
import { createIncident, listIncidents } from "@/server/incidents/incidents";
import { createSingleIncident } from "@/server/incidents/single-incident";
import { listEntries } from "@/server/journal/journal";
import { createVehicle } from "@/server/masterdata/vehicles";
import { listRecordArchives } from "@/server/patient-records/record-archives";
import * as recordPdf from "@/server/patient-records/record-pdf";
import { createRecord } from "@/server/patient-records/records";
import { deployVehicle } from "@/server/vehicles/frame-operation-vehicles";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import {
  type Bad,
  INVALID_ID,
  NOT_A_UUID,
  rejects,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { liveEventsFor } from "@/test/live-events";
import {
  aUhs,
  aUhsDevice,
  testKeyStore,
  testPatientContext,
} from "@/test/patient-device";
import { signIn, signInAs } from "@/test/sign-in";
import { uploadsDirPerTest } from "@/test/uploads-dir";
import * as actions from "./lifecycle-actions";

const NIL_UUID = "00000000-0000-0000-0000-000000000001";

const {
  closeFrameOperationAction,
  markNotConductedAction,
  openPreparedFrameOperationAction,
  createArchiveAction,
  setPlannedStartAction,
  expandToFrameOperationAction,
  sendArchiveMailAction,
} = actions;

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous" ? undefined : await signIn(state.db as Db, caller);
};

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: [
    "closeFrameOperationAction",
    "createArchiveAction",
    "openPreparedFrameOperationAction",
    "markNotConductedAction",
    "setPlannedStartAction",
    "expandToFrameOperationAction",
    "sendArchiveMailAction",
  ],
});

it("offers no way to delete an Rahmeneinsatz", () => {
  expect(Object.keys(actions).filter((name) => /delete/i.test(name))).toEqual(
    [],
  );
});

expectBadCallsRejected(
  actions,
  {
    closeFrameOperationAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        closeFrameOperationAction(NOT_A_UUID),
      ),
      rejects("an Rahmeneinsatz-ID as a number", INVALID_ID, () =>
        closeFrameOperationAction(7 as Bad),
      ),
    ],
    createArchiveAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        createArchiveAction(NOT_A_UUID),
      ),
      rejects("an Rahmeneinsatz-ID of null", INVALID_ID, () =>
        createArchiveAction(null as Bad),
      ),
    ],
    openPreparedFrameOperationAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        openPreparedFrameOperationAction(NOT_A_UUID),
      ),
      ...[
        null,
        "x",
        { takeOver: [] },
        { takeOver: ["x"], leave: [] },
        { takeOver: [], leave: [], seen: "x" },
        { takeOver: [], leave: [], seen: { x: "Status 2" } },
        { takeOver: [], leave: [], seen: { [NIL_UUID]: 7 } },
      ].map((decisions) =>
        rejects(
          `the decisions ${JSON.stringify(decisions)}`,
          "Die Entscheidungen sind ungültig.",
          (f) =>
            openPreparedFrameOperationAction(
              f.frameOperationId,
              decisions as Bad,
            ),
        ),
      ),
    ],
    setPlannedStartAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        setPlannedStartAction(NOT_A_UUID, ""),
      ),
      rejects(
        "a geplanter Beginn as a number",
        "Der geplante Beginn muss Text sein.",
        (f) => setPlannedStartAction(f.frameOperationId, 7 as Bad),
      ),
      rejects(
        "a geplanter Beginn that is no date",
        "Der geplante Beginn ist ungültig.",
        (f) => setPlannedStartAction(f.frameOperationId, "morgen"),
      ),
    ],
    expandToFrameOperationAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        expandToFrameOperationAction(NOT_A_UUID),
      ),
    ],
    markNotConductedAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        markNotConductedAction(NOT_A_UUID),
      ),
    ],
    sendArchiveMailAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        sendArchiveMailAction(NOT_A_UUID, MAIL),
      ),
      rejects("a message of null", "Ungültige Nachricht.", (f) =>
        sendArchiveMailAction(f.frameOperationId, null as Bad),
      ),
      rejects(
        "a recipient with an injected header",
        "„a@example.org bcc: b@example.org“ ist keine gültige E-Mail-Adresse.",
        (f) =>
          sendArchiveMailAction(f.frameOperationId, {
            ...MAIL,
            recipients: ["a@example.org\r\nBcc: b@example.org"],
          }),
      ),
    ],
  },
  { db: () => state.db as Db, actAs },
);

const MAIL = {
  recipients: ["leitung@example.org"],
  subject: "Archiv Hochwasser",
  text: "Anbei das Archiv.",
};

function configureSmtp() {
  vi.stubEnv("SMTP_HOST", "mail.example.org");
  vi.stubEnv("SMTP_PORT", "");
  vi.stubEnv("SMTP_USER", "");
  vi.stubEnv("SMTP_PASSWORD", "");
  vi.stubEnv("SMTP_FROM", "lage@example.org");
}

async function frameOperationWithUpload(status: "active" | "closed") {
  const db = state.db as Db;
  const op = await createFrameOperation(db, { name: "Hochwasser" });
  await storeOverlayImage(op.id, Buffer.from("plan"));
  if (status === "closed") await closeFrameOperation(db, op.id);
  return op;
}

// Jeder Test bekommt ein eigenes Uploads-Verzeichnis.
uploadsDirPerTest();

beforeEach(async () => {
  state.db = await freshDb();
  state.keys = testKeyStore();
  state.patients = false;
  state.token = undefined;
  state.revalidatedPaths = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  smtp.sent = [];
  smtp.refuse = null;
});

describe("closeFrameOperationAction", () => {
  it("closes for good, archives the ETB, refreshes the Rahmeneinsatz and the overview, and notifies its clients", async () => {
    state.token = await signInAs(state.db as Db, "chefin", "fuehrung");
    const op = await frameOperationWithUpload("active");
    const { result, events } = await liveEventsFor(op.id, () =>
      closeFrameOperationAction(op.id),
    );

    expect(result).toEqual({});
    expect(await getFrameOperation(state.db as Db, op.id)).toMatchObject({
      status: "closed",
    });
    expect(await getArchiveInfo(state.db as Db, op.id)).toMatchObject({
      createdBy: "chefin",
    });
    expect(state.revalidatedPaths).toEqual(
      expect.arrayContaining([`/rahmeneinsaetze/${op.id}`, "/rahmeneinsaetze"]),
    );
    expect(events).toBeGreaterThanOrEqual(1);
  });

  it("stays closed when the archive fails, and says how to make it later", async () => {
    await actAs("fuehrung");
    const op = await frameOperationWithUpload("active");
    vi.spyOn(archivePdf, "renderArchivePdf").mockRejectedValueOnce(
      new Error("kaputt"),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await closeFrameOperationAction(op.id)).toEqual({
      error: ARCHIVE_FAILED,
    });

    expect((await getFrameOperation(state.db as Db, op.id))?.status).toBe(
      "closed",
    );
    expect(await getArchiveInfo(state.db as Db, op.id)).toBeNull();
    expect(await createArchiveAction(op.id)).toEqual({});
    expect(await getArchiveInfo(state.db as Db, op.id)).not.toBeNull();
  });
});

describe("closeFrameOperationAction with Patientenprotokollen", () => {
  async function withRecords() {
    const db = state.db as Db;
    state.patients = true;
    const op = await frameOperationWithUpload("active");
    const ctx = testPatientContext(db, state.keys as never);
    const device = await aUhsDevice(db, await aUhs(db, op.id));
    await createRecord(ctx, device, { kind: "einfaches-ereignis" });
    await createRecord(ctx, device, { kind: "kleines-protokoll" });
    return op;
  }

  it("files every Patientenprotokoll as PDF/A", async () => {
    await actAs("fuehrung");
    const op = await withRecords();

    expect(await closeFrameOperationAction(op.id)).toEqual({});
    expect(
      (await listRecordArchives(state.db as Db, op.id)).map((a) => a.number),
    ).toEqual([1, 2]);
  });

  it("puts the figures of each UHS into the archive", async () => {
    await actAs("fuehrung");
    const op = await withRecords();
    const render = vi.spyOn(archivePdf, "renderArchivePdf");

    expect(await closeFrameOperationAction(op.id)).toEqual({});
    expect(render.mock.calls[0][0].uhs).toEqual([
      expect.objectContaining({ name: "UHS 1", patients: 2 }),
    ]);
  });

  it("stays closed when the PDF/A fail, says that only they are missing, and makes them with „Archiv erzeugen“", async () => {
    await actAs("fuehrung");
    const op = await withRecords();
    vi.spyOn(recordPdf, "renderRecordPdf").mockRejectedValueOnce(
      new Error("kaputt"),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await closeFrameOperationAction(op.id)).toEqual({
      error: RECORD_ARCHIVES_FAILED,
    });
    expect((await getFrameOperation(state.db as Db, op.id))?.status).toBe(
      "closed",
    );
    expect(await getArchiveInfo(state.db as Db, op.id)).not.toBeNull();
    // Nur das eine fehlt; das andere Protokoll ist abgelegt.
    expect(
      (await listRecordArchives(state.db as Db, op.id)).map((a) => a.number),
    ).toEqual([2]);

    expect(await createArchiveAction(op.id)).toEqual({});
    expect(await listRecordArchives(state.db as Db, op.id)).toHaveLength(2);
  });
});

describe("createArchiveAction", () => {
  it("refuses an Rahmeneinsatz that is still active", async () => {
    await actAs("fuehrung");
    const op = await frameOperationWithUpload("active");

    expect(await createArchiveAction(op.id)).toEqual({
      error: "Ein Archiv gibt es nur für einen abgeschlossenen Rahmeneinsatz.",
    });
  });
});

describe("sendArchiveMailAction", () => {
  it("mails the archive of a closed Rahmeneinsatz and notes it in the technisches Einsatzprotokoll", async () => {
    configureSmtp();
    state.token = await signInAs(state.db as Db, "chefin", "fuehrung");
    const op = await frameOperationWithUpload("active");
    expect(await closeFrameOperationAction(op.id)).toEqual({});

    expect(await sendArchiveMailAction(op.id, MAIL)).toEqual({});

    expect(smtp.sent).toHaveLength(1);
    expect(smtp.sent[0]).toMatchObject({
      from: "lage@example.org",
      to: ["leitung@example.org"],
      subject: "Archiv Hochwasser",
    });
    const attachments = smtp.sent[0].attachments as { filename: string }[];
    expect(attachments.map((a) => a.filename)).toEqual([
      "Hochwasser (Fassung 1) - Archiv.pdf",
    ]);
    expect((await listLogEntries(state.db as Db, op.id)).at(-1)).toMatchObject({
      kind: "archiv-versendet",
      actor: "chefin",
    });
  });

  it("sends no Patientenprotokoll along, only the archive", async () => {
    configureSmtp();
    const db = state.db as Db;
    state.patients = true;
    state.token = await signInAs(db, "chefin", "fuehrung");
    const op = await frameOperationWithUpload("active");
    const ctx = testPatientContext(db, state.keys as never);
    const device = await aUhsDevice(db, await aUhs(db, op.id));
    await createRecord(ctx, device, { kind: "einfaches-ereignis" });
    expect(await closeFrameOperationAction(op.id)).toEqual({});
    expect(await listRecordArchives(db, op.id)).toHaveLength(1);

    expect(await sendArchiveMailAction(op.id, MAIL)).toEqual({});

    const attachments = smtp.sent[0].attachments as { filename: string }[];
    expect(attachments.map((a) => a.filename)).toEqual([
      "Hochwasser (Fassung 1) - Archiv.pdf",
    ]);
  });

  it("reports a refusing mail server as an error and notes it", async () => {
    configureSmtp();
    smtp.refuse = Object.assign(new Error("Greeting never received"), {
      code: "ETIMEDOUT",
    });
    state.token = await signInAs(state.db as Db, "chefin", "fuehrung");
    const op = await frameOperationWithUpload("active");
    await closeFrameOperationAction(op.id);

    expect(await sendArchiveMailAction(op.id, MAIL)).toEqual({
      error: "Der Versand ist fehlgeschlagen: Greeting never received",
    });
    expect((await listLogEntries(state.db as Db, op.id)).at(-1)).toMatchObject({
      kind: "archiv-versand-fehlgeschlagen",
    });
  });

  it("is refused without SMTP configuration", async () => {
    for (const name of [
      "SMTP_HOST",
      "SMTP_PORT",
      "SMTP_USER",
      "SMTP_PASSWORD",
      "SMTP_FROM",
    ]) {
      vi.stubEnv(name, "");
    }
    state.token = await signInAs(state.db as Db, "chefin", "fuehrung");
    const op = await frameOperationWithUpload("active");
    await closeFrameOperationAction(op.id);

    expect(await sendArchiveMailAction(op.id, MAIL)).toEqual({
      error: "Der Versand per E-Mail ist nicht eingerichtet.",
    });
    expect(smtp.sent).toEqual([]);
  });
});

describe("closeFrameOperationAction with an open Einsatz", () => {
  it("closes the Einsatz too, in the name of the acting user", async () => {
    state.token = await signInAs(state.db as Db, "chefin", "fuehrung");
    const op = await frameOperationWithUpload("active");
    await createIncident(state.db as Db, {
      frameOperationId: op.id,
      title: "Läufer",
      actor: "anna",
    });

    expect(await closeFrameOperationAction(op.id)).toEqual({});

    expect((await listIncidents(state.db as Db, op.id))[0]).toMatchObject({
      status: "closed",
      closedBy: "chefin",
    });
  });
});

describe.each([
  [
    "openPreparedFrameOperationAction",
    openPreparedFrameOperationAction,
    { status: "active", notConducted: false },
  ],
  [
    "markNotConductedAction",
    markNotConductedAction,
    { status: "closed", notConducted: true },
  ],
] as const)("%s", (_, change, after) => {
  it("changes the Vorbereitung, refreshes the Rahmeneinsatz and the overview, and notifies its clients", async () => {
    await actAs("fuehrung");
    const db = state.db as Db;
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });

    const { result, events } = await liveEventsFor(op.id, () => change(op.id));

    expect(result).toEqual({});
    expect(await getFrameOperation(db, op.id)).toMatchObject(after);
    expect(state.revalidatedPaths).toEqual(
      expect.arrayContaining([`/rahmeneinsaetze/${op.id}`, "/rahmeneinsaetze"]),
    );
    expect(events).toBe(1);
  });
});

describe("openPreparedFrameOperationAction", () => {
  it("writes „Dienst eröffnet“ in the name of the acting user", async () => {
    state.token = await signInAs(state.db as Db, "chefin", "fuehrung");
    const db = state.db as Db;
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });

    await openPreparedFrameOperationAction(op.id);

    expect(await listEntries(db, op.id)).toMatchObject([
      { text: "Dienst eröffnet", author: "chefin" },
    ]);
  });
});

describe("openPreparedFrameOperationAction taking over a vehicle from a running Rahmeneinsatz", () => {
  async function inBoth() {
    const db = state.db as Db;
    const running = await createFrameOperation(db, { name: "Stadtfest" });
    const planned = await prepareFrameOperation(db, {
      name: "Weinfest",
      actor: "chef",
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
    const old = await deployVehicle(db, {
      frameOperationId: running.id,
      vehicleId: vehicle.id,
      actor: "a",
    });
    const rtw = await deployVehicle(db, {
      frameOperationId: planned.id,
      vehicleId: vehicle.id,
      actor: "a",
    });
    return { running, planned, rtw, old };
  }

  it("tells the running Rahmeneinsatz live that the vehicle left", async () => {
    await actAs("fuehrung");
    const { running, planned, rtw } = await inBoth();

    const { result, events } = await liveEventsFor(running.id, () =>
      openPreparedFrameOperationAction(planned.id, {
        takeOver: [rtw.id],
        leave: [],
      }),
    );

    expect(result).toEqual({});
    expect(events).toBeGreaterThan(0);
  });

  it("refuses when the vehicle changed since the dialog, and shows the new state", async () => {
    await actAs("fuehrung");
    const db = state.db as Db;
    const { planned, rtw, old } = await inBoth();
    await db.query(
      "UPDATE frame_operation_vehicles SET status = 3 WHERE id = $1",
      [old.id],
    );
    state.revalidatedPaths.length = 0;

    expect(
      await openPreparedFrameOperationAction(planned.id, {
        takeOver: [rtw.id],
        leave: [],
        seen: { [rtw.id]: "Stadtfest\u0000Status 2" },
      }),
    ).toEqual({ error: START_CONFLICTS_CHANGED });
    expect(state.revalidatedPaths).toContain(`/rahmeneinsaetze/${planned.id}`);
  });
});

describe("setPlannedStartAction", () => {
  it("changes the geplanter Beginn on the Berlin clock, clears it, and refreshes the overview", async () => {
    state.token = await signInAs(state.db as Db, "chefin", "fuehrung");
    const db = state.db as Db;
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });

    expect(await setPlannedStartAction(op.id, "2026-12-05T09:00")).toEqual({});
    expect((await getFrameOperation(db, op.id))?.plannedStart).toEqual(
      new Date("2026-12-05T08:00:00Z"),
    );
    expect(state.revalidatedPaths).toContain("/rahmeneinsaetze");

    expect(await setPlannedStartAction(op.id, "")).toEqual({});
    expect((await getFrameOperation(db, op.id))?.plannedStart).toBeNull();
  });

  it("refuses a change once the Dienst is open", async () => {
    await actAs("fuehrung");
    const db = state.db as Db;
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });
    await openPreparedFrameOperationAction(op.id);

    expect(await setPlannedStartAction(op.id, "2026-12-05T09:00")).toEqual({
      error: "Der geplante Beginn lässt sich nur in der Vorbereitung ändern.",
    });
  });
});

describe("expandToFrameOperationAction", () => {
  it("expands an Einzeleinsatz in the name of the acting user and refreshes the overview", async () => {
    state.token = await signInAs(state.db as Db, "chefin", "fuehrung");
    const db = state.db as Db;
    const { frameOperationId } = await createSingleIncident(db, {
      title: "Brand",
      actor: "chef",
    });

    expect(await expandToFrameOperationAction(frameOperationId)).toEqual({});

    expect((await getFrameOperation(db, frameOperationId))?.kind).toBe("frame");
    expect((await listEntries(db, frameOperationId)).at(-1)?.author).toBe(
      "chefin",
    );
    expect(state.revalidatedPaths).toContain("/rahmeneinsaetze");
  });
});
