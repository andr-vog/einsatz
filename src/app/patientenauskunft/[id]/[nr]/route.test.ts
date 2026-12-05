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
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));

import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import {
  findPatientDevice,
  type PatientDevice,
} from "@/server/patient-records/patient-devices";
import { listRecordReads } from "@/server/patient-records/read-log";
import {
  createRecord,
  saveRecordValues,
} from "@/server/patient-records/records";
import { freshDb } from "@/test/db";
import {
  aUhs,
  signInUhsDevice,
  testKeyStore,
  testPatientContext,
} from "@/test/patient-device";
import {
  expectNonUuidObjectIdRefused,
  expectRouteRequiresLogin,
  type SendAs,
} from "@/test/route-checks";
import { signIn, signInWithSecondFactor } from "@/test/sign-in";
import { routeParams } from "@/test/upload-request";
import * as route from "./route";
import { GET } from "./route";

const NO_SUCH_ID = "00000000-0000-4000-8000-000000000000";

const db = () => state.db as Db;

beforeEach(async () => {
  state.db = await freshDb();
  state.keys = testKeyStore();
  state.token = undefined;
});

/** Ein Rahmeneinsatz mit P 1 von „Max Müller“. */
async function aRecordOfMax() {
  const op = await createFrameOperation(db(), { name: "Stadtlauf" });
  const ctx = testPatientContext(db(), state.keys as never);
  const device = (await findPatientDevice(
    db(),
    await signInUhsDevice(db(), await aUhs(db(), op.id)),
  )) as PatientDevice;
  const { id } = await createRecord(ctx, device, {
    kind: "kleines-protokoll",
  });
  await saveRecordValues(ctx, device, id, [
    { key: "personalien.vorname", value: "Max", base: null },
    { key: "personalien.nachname", value: "Müller", base: null },
  ]);
  return { op, id };
}

const get = (id: string, nr = "1") =>
  GET(new Request(`http://localhost/patientenauskunft/${id}/${nr}`), {
    params: routeParams({ id, nr }).params,
  });

const sendAs: SendAs = async (caller) => {
  if (caller === "anonymous") state.token = undefined;
  else if (caller === "an unknown session") state.token = "no-such-session";
  else state.token = await signInWithSecondFactor(db());
};

expectRouteRequiresLogin(
  route,
  { GET: { send: () => get(NO_SUCH_ID), answer: { redirectTo: "/login" } } },
  { sendAs },
);

expectNonUuidObjectIdRefused(route, {
  GET: {
    send: async () => {
      state.token = await signInWithSecondFactor(db(), "fuehrung");
      return get((await aRecordOfMax()).op.id, "P1");
    },
    answer: { status: 404 },
    stored: async () =>
      (await db().query("SELECT * FROM patient.read_log")).rows,
  },
});

describe("GET /patientenauskunft/[id]/[nr]", () => {
  it("serves the Auskunft with contents and reads to the Führung, as a read itself", async () => {
    state.token = await signInWithSecondFactor(db(), "fuehrung");
    const { op, id } = await aRecordOfMax();

    const response = await get(op.id);

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Content-Disposition")).toContain(
      'filename="Auskunft Stadtlauf - P 1.pdf"',
    );
    const doc = await getDocument({
      data: new Uint8Array(await response.arrayBuffer()),
    }).promise;
    const { items } = await (await doc.getPage(1)).getTextContent();
    const text = items.map((i) => ("str" in i ? i.str : "")).join(" ");
    expect(text).toContain("Auskunft");
    expect(text).toContain("Müller");
    expect(await listRecordReads(db(), id)).toHaveLength(1);
  });

  it("is not found for an admin while the Rahmeneinsatz runs and for an unknown number", async () => {
    state.token = await signInWithSecondFactor(db(), "admin");
    const { op } = await aRecordOfMax();
    expect((await get(op.id)).status).toBe(404);
    state.token = await signInWithSecondFactor(db(), "fuehrung");
    expect((await get(op.id, "2")).status).toBe(404);
  });

  it("refuses a session without second factor and reads nothing", async () => {
    const { op, id } = await aRecordOfMax();
    state.token = await signIn(db(), "fuehrung");
    expect((await get(op.id)).status).toBe(403);
    expect(await listRecordReads(db(), id)).toEqual([]);
  });
});
