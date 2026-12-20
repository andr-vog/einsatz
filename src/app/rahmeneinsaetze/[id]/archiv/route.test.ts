import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

// IO-/Trust-Grenzen faken, damit die echte Routen-Logik unverändert läuft.
const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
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

import { createArchive, readArchivePdf } from "@/server/archive/archives";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { freshDb } from "@/test/db";
import { appendLateEntry } from "@/test/late-entry";
import { expectRouteRequiresLogin, type SendAs } from "@/test/route-checks";
import { signIn } from "@/test/sign-in";
import { routeParams } from "@/test/upload-request";
import * as route from "./route";
import { GET } from "./route";

const db = () => state.db as Db;
const NO_SUCH_ID = "00000000-0000-4000-8000-000000000000";

const get = (id: string, query = "") =>
  GET(new Request(`http://localhost/rahmeneinsaetze/${id}/archiv${query}`), {
    params: routeParams({ id }).params,
  });

const sendAs: SendAs = async (caller) => {
  if (caller === "anonymous") state.token = undefined;
  else if (caller === "an unknown session") state.token = "no-such-session";
  else state.token = await signIn(db());
};

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
});

expectRouteRequiresLogin(
  route,
  { GET: { send: () => get(NO_SUCH_ID), answer: { redirectTo: "/login" } } },
  { sendAs },
);

async function archived(name = "Stadtlauf „Nord“") {
  const op = await createFrameOperation(db(), { name });
  await closeFrameOperation(db(), op.id, "chef");
  await createArchive(db(), op.id, "chef");
  return op;
}

describe("GET /rahmeneinsaetze/[id]/archiv", () => {
  it("serves the stored PDF as a download, with its SHA-256", async () => {
    state.token = await signIn(db(), "fuehrungsassistenz");
    const op = await archived();
    state.token = await signIn(db(), "fuehrung");

    const response = await get(op.id);

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toBe(
      `attachment; filename="Stadtlauf Nord (Fassung 1) - Archiv.pdf"; filename*=UTF-8''${encodeURIComponent("Stadtlauf „Nord“ (Fassung 1) – Archiv.pdf")}`,
    );
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const body = Buffer.from(await response.arrayBuffer());
    expect(body.subarray(0, 8).toString()).toBe("%PDF-1.7");
    expect(response.headers.get("X-Content-SHA256")).toBe(
      createHash("sha256").update(body).digest("hex"),
    );
  });

  it("serves the newest version by default and an earlier one on request", async () => {
    state.token = await signIn(db(), "fuehrung");
    const op = await archived("Stadtlauf");
    const first = await readArchivePdf(db(), op.id);
    await appendLateEntry(db(), op.id);
    await createArchive(db(), op.id, "chef");

    const newest = await get(op.id);
    const earlier = await get(op.id, "?fassung=1");

    expect(newest.headers.get("Content-Disposition")).toContain(
      'filename="Stadtlauf (Fassung 2) - Archiv.pdf"',
    );
    expect(earlier.headers.get("X-Content-SHA256")).toBe(first?.sha256);
    expect(earlier.headers.get("Content-Disposition")).toContain(
      'filename="Stadtlauf (Fassung 1, ohne letzten Nachtrag) - Archiv.pdf"',
    );
    expect((await get(op.id, "?fassung=3")).status).toBe(404);
    expect((await get(op.id, "?fassung=x")).status).toBe(404);
  });

  it("answers 404 while there is no archive", async () => {
    state.token = await signIn(db());
    const op = await createFrameOperation(db(), { name: "Läuft" });

    expect((await get(op.id)).status).toBe(404);
  });

  it("answers 404 for an ID that is not a UUID", async () => {
    state.token = await signIn(db());
    expect((await get("op-1")).status).toBe(404);
  });

  it("sends a Führungsassistenz of another Rahmeneinsatz to the overview", async () => {
    const op = await archived();
    state.token = await signIn(db(), "fuehrungsassistenz");

    await expect(get(op.id)).rejects.toMatchObject({
      redirectTo: "/uebersicht",
    });
  });
});
