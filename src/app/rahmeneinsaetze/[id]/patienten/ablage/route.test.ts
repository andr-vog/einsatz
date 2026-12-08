import { createHash } from "node:crypto";
import { unzipSync } from "fflate";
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
import { expectRouteRequiresLogin, type SendAs } from "@/test/route-checks";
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

const get = (id: string) =>
  GET(new Request(`http://localhost/rahmeneinsaetze/${id}/patienten/ablage`), {
    params: routeParams({ id }).params,
  });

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

/** Ein abgeschlossener Rahmeneinsatz mit P 1 und P 2 und deren PDF/A. */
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
  await createRecord(ctx, device, { kind: "kleines-protokoll" });
  await beforeClose(op.id);
  if (close) {
    await closeFrameOperation(db(), op.id, "chef");
    await createRecordArchives(ctx, op.id, "chef");
  }
  return op;
}

describe("GET /rahmeneinsaetze/[id]/patienten/ablage", () => {
  it("serves all PDF/A of the Rahmeneinsatz with their checksums as a ZIP to an admin, logging each read", async () => {
    state.token = await signInWithSecondFactor(db(), "admin");
    const op = await archived();

    const response = await get(op.id);

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/zip");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Content-Disposition")).toBe(
      `attachment; filename="Stadtlauf Nord - Patientenprotokolle.zip"; filename*=UTF-8''${encodeURIComponent("Stadtlauf „Nord“ – Patientenprotokolle.zip")}`,
    );
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual([
      "SHA256SUMS.txt",
      "Stadtlauf Nord - P 1.pdf",
      "Stadtlauf Nord - P 2.pdf",
    ]);
    const sha = createHash("sha256")
      .update(files["Stadtlauf Nord - P 1.pdf"])
      .digest("hex");
    expect(new TextDecoder().decode(files["SHA256SUMS.txt"])).toContain(
      `${sha}  Stadtlauf Nord - P 1.pdf`,
    );
    for (const archive of await listRecordArchives(db(), op.id)) {
      expect(await listRecordReads(db(), archive.recordId)).toHaveLength(1);
    }
  });

  it("refuses a Führungsassistenz; is not found and while the Rahmeneinsatz runs", async () => {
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
    const running = await archived(false);
    expect((await get(running.id)).status).toBe(404);
  });

  it("refuses a session without second factor and logs no read", async () => {
    const op = await archived();
    state.token = await signIn(db(), "fuehrung");

    expect((await get(op.id)).status).toBe(403);
    for (const archive of await listRecordArchives(db(), op.id)) {
      expect(await listRecordReads(db(), archive.recordId)).toEqual([]);
    }
  });
});
