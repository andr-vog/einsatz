import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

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

import { freshDb } from "@/test/db";
import { expectRouteRequiresLogin, type SendAs } from "@/test/route-checks";
import { signIn } from "@/test/sign-in";
import * as route from "./route";
import { GET } from "./route";

const db = () => state.db as Db;
const NEWEST = "b".repeat(40);

const sendAs: SendAs = async (caller) => {
  if (caller === "anonymous") state.token = undefined;
  else if (caller === "an unknown session") state.token = "no-such-session";
  else state.token = await signIn(db(), "admin");
};

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
  const dir = mkdtempSync(join(tmpdir(), "einsatz-update-"));
  mkdirSync(join(dir, "status"));
  writeFileSync(
    join(dir, "status", "stand"),
    `neueste=${NEWEST}\nlauf=laeuft\n`,
  );
  vi.stubEnv("UPDATE_DIR", dir);
  return () => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  };
});

expectRouteRequiresLogin(
  route,
  { GET: { send: () => GET(), answer: { redirectTo: "/login" } } },
  { sendAs },
);

describe("GET /admin/aktualisierung/stand", () => {
  it("serves the state of the update service to admins", async () => {
    await sendAs("user");
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({
      installed: true,
      latest: NEWEST,
      run: { state: "laeuft" },
    });
  });

  it.each(["fuehrung", "fuehrungsassistenz"] as const)(
    "sends %s to the overview",
    async (role) => {
      state.token = await signIn(db(), role);
      await expect(GET()).rejects.toMatchObject({
        redirectTo: "/uebersicht",
      });
    },
  );
});
