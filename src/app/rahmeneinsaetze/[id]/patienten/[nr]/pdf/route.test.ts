import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  keys: undefined as unknown,
  token: undefined as string | undefined,
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("@/server/patient-records/patient-db", () => ({
  getPatientDb: () => state.db,
  patientRecordsEnabled: () => true,
}));
vi.mock("@/server/patient-records/key-store", async (original) => ({
  ...(await original<object>()),
  patientKeyStore: () => state.keys,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
    set: () => {},
    delete: () => {},
  }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { findUserBySessionToken } from "@/server/auth/sessions";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import type { PatientDevice } from "@/server/patient-records/patient-devices";
import { listRecordReads } from "@/server/patient-records/read-log";
import {
  createRecordArchives,
  listRecordArchives,
} from "@/server/patient-records/record-archives";
import { createRecord } from "@/server/patient-records/records";
import { freshDb } from "@/test/db";
import {
  aUhs,
  aUhsDevice,
  testKeyStore,
  testPatientContext,
} from "@/test/patient-device";
import {
  expectNonUuidObjectIdRefused,
  expectRouteRequiresLogin,
  type SendAs,
} from "@/test/route-checks";
import {
  assignAsAssistant,
  signIn,
  signInWithSecondFactor,
} from "@/test/sign-in";
import { routeParams } from "@/test/upload-request";
import * as route from "./route";
import { GET } from "./route";

const db = () => state.db as Db;
const NO_SUCH_ID = "00000000-0000-4000-8000-000000000000";

const get = (id: string, nr = "1") =>
  GET(
    new Request(`http://localhost/rahmeneinsaetze/${id}/patienten/${nr}/pdf`),
    { params: routeParams({ id, nr }).params },
  );

const sendAs: SendAs = async (caller) => {
  if (caller === "anonymous") state.token = undefined;
  else if (caller === "an unknown session") state.token = "no-such-session";
  else state.token = await signInWithSecondFactor(db());
};

beforeEach(async () => {
  state.db = await freshDb();
  state.keys = testKeyStore();
  state.token = undefined;
});

expectRouteRequiresLogin(
  route,
  { GET: { send: () => get(NO_SUCH_ID), answer: { redirectTo: "/login" } } },
  { sendAs },
);

const readLogRows = async () =>
  (await db().query("SELECT * FROM patient.read_log")).rows;

expectNonUuidObjectIdRefused(route, {
  GET: {
    send: async () => {
      state.token = await signInWithSecondFactor(db(), "fuehrung");
      return get((await archived()).id, "P1");
    },
    answer: { status: 404 },
    stored: readLogRows,
  },
});

/** Ein abgeschlossener Rahmeneinsatz mit P 1 und dessen PDF/A. */
async function archived(
  close = true,
  beforeClose: (id: string) => Promise<unknown> = async () => {},
) {
  const op = await createFrameOperation(db(), { name: "Stadtlauf „Nord“" });
  const ctx = testPatientContext(db(), state.keys as never);
  const device = (await aUhsDevice(
    db(),
    await aUhs(db(), op.id),
  )) as PatientDevice;
  await createRecord(ctx, device, { kind: "einfaches-ereignis" });
  await beforeClose(op.id);
  if (close) {
    await closeFrameOperation(db(), op.id, "chef");
    await createRecordArchives(ctx, op.id, "chef");
  }
  return op;
}

describe("GET /rahmeneinsaetze/[id]/patienten/[nr]/pdf", () => {
  it("serves the PDF/A of a record to the Führung as a download, with its SHA-256, and logs the read", async () => {
    state.token = await signInWithSecondFactor(db(), "fuehrung");
    const op = await archived();

    const response = await get(op.id);

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Content-Disposition")).toBe(
      `attachment; filename="Stadtlauf Nord - P 1.pdf"; filename*=UTF-8''${encodeURIComponent("Stadtlauf „Nord“ – P 1.pdf")}`,
    );
    const pdf = Buffer.from(await response.arrayBuffer());
    expect(response.headers.get("X-Content-SHA256")).toBe(
      createHash("sha256").update(pdf).digest("hex"),
    );
    const [archive] = await listRecordArchives(db(), op.id);
    expect(await listRecordReads(db(), archive.recordId)).toHaveLength(1);
  });

  it("refuses a Führungsassistenz; is not found, while the Rahmeneinsatz runs, and for an unknown number", async () => {
    state.token = await signInWithSecondFactor(db(), "fuehrungsassistenz");
    const me = await findUserBySessionToken(db(), state.token);
    const op = await archived(true, (id) =>
      assignAsAssistant(db(), id, me?.id as string),
    );
    // Mit dem Abschluss endet die Einteilung; in der vollen Anwendung bleibt
    // sie, wer anderswo eingeteilt ist.
    const elsewhere = await createFrameOperation(db(), { name: "Anderswo" });
    await assignAsAssistant(db(), elsewhere.id, me?.id as string);
    await expect(get(op.id)).rejects.toMatchObject({
      redirectTo: "/uebersicht",
    });

    state.token = await signInWithSecondFactor(db(), "fuehrung");
    expect((await get(op.id, "2")).status).toBe(404);
    expect((await get(op.id, "x")).status).toBe(404);
    const running = await archived(false);
    expect((await get(running.id)).status).toBe(404);
  });

  it("refuses a session without second factor and logs no read", async () => {
    const op = await archived();
    state.token = await signIn(db(), "fuehrung");

    expect((await get(op.id)).status).toBe(403);
    const [archive] = await listRecordArchives(db(), op.id);
    expect(await listRecordReads(db(), archive.recordId)).toEqual([]);
  });
});
