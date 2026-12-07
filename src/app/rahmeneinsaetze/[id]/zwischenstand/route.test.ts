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

import { NO_ROUTE } from "@/journal/entry-route";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { appendEntry } from "@/server/journal/journal";
import { freshDb } from "@/test/db";
import { expectRouteRequiresLogin, type SendAs } from "@/test/route-checks";
import { signIn } from "@/test/sign-in";
import { routeParams } from "@/test/upload-request";
import * as route from "./route";
import { GET } from "./route";

const db = () => state.db as Db;
const NO_SUCH_ID = "00000000-0000-4000-8000-000000000000";

const get = (id: string) =>
  GET(new Request(`http://localhost/rahmeneinsaetze/${id}/zwischenstand`), {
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

describe("GET /rahmeneinsaetze/[id]/zwischenstand", () => {
  it("serves the running ETB as a PDF download, made fresh on each call", async () => {
    state.token = await signIn(db());
    const op = await createFrameOperation(db(), { name: "Stadtlauf „Nord“" });
    await appendEntry(db(), {
      frameOperationId: op.id,
      text: "Lage ruhig",
      type: "manuell",
      author: "anna",
      route: NO_ROUTE,
    });

    const response = await get(op.id);

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toBe(
      `attachment; filename="Stadtlauf Nord - ETB Zwischenstand.pdf"; filename*=UTF-8''${encodeURIComponent("Stadtlauf „Nord“ – ETB Zwischenstand.pdf")}`,
    );
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const body = Buffer.from(await response.arrayBuffer());
    expect(body.subarray(0, 8).toString()).toBe("%PDF-1.7");
  });

  it("answers 404 for a closed Rahmeneinsatz, whose ETB is in its archive", async () => {
    state.token = await signIn(db());
    const op = await createFrameOperation(db(), { name: "Vorbei" });
    await closeFrameOperation(db(), op.id, "chef");

    expect((await get(op.id)).status).toBe(404);
  });

  it("answers 404 for an ID that is not a UUID", async () => {
    state.token = await signIn(db());
    expect((await get("op-1")).status).toBe(404);
  });

  it("sends a Führungsassistenz of another Rahmeneinsatz to the overview", async () => {
    const op = await createFrameOperation(db(), { name: "Läuft" });
    state.token = await signIn(db(), "fuehrungsassistenz");

    await expect(get(op.id)).rejects.toMatchObject({
      redirectTo: "/uebersicht",
    });
  });
});
