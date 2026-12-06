import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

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
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { listSystemLogEntries } from "@/server/systemlog/system-log";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import { type Bad, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn, signInWithSecondFactor } from "@/test/sign-in";
import * as actions from "./actions";

const { checkForUpdateAction, startUpdateAction } = actions;

const RUNNING = "a".repeat(40);
const NEWEST = "b".repeat(40);

let db: Db;
let dir: string;

const order = () => readFile(join(dir, "auftrag", "auftrag"), "utf8");

// Admins melden sich hier mit zweitem Faktor an, wie es für sie Pflicht ist.
const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous"
      ? undefined
      : caller === "admin"
        ? await signInWithSecondFactor(db, caller)
        : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  dir = mkdtempSync(join(tmpdir(), "einsatz-update-"));
  mkdirSync(join(dir, "status"));
  mkdirSync(join(dir, "auftrag"));
  writeFileSync(
    join(dir, "status", "stand"),
    `ausgecheckt=${RUNNING}\nneueste=${NEWEST}\nlauf=ok\n`,
  );
  vi.stubEnv("UPDATE_DIR", dir);
  vi.stubEnv("EINSATZ_VERSION", RUNNING);
  return () => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  };
});

expectEveryActionRequiresLogin(actions, {
  adminOnly: ["checkForUpdateAction", "startUpdateAction"],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    checkForUpdateAction: "takes no input",
    startUpdateAction: [
      rejects("no commit", "Unbekannte Version.", () =>
        startUpdateAction("main"),
      ),
      rejects("no text", "Unbekannte Version.", () =>
        startUpdateAction({ a: 1 } as Bad),
      ),
      rejects(
        "a commit that is not the newest",
        "Diese Version ist nicht mehr die neueste. Bitte neu prüfen.",
        () => startUpdateAction("c".repeat(40)),
      ),
    ],
  },
  { db: () => db, actAs },
);

describe("checkForUpdateAction", () => {
  it("asks the service to check", async () => {
    await actAs("admin");
    expect(await checkForUpdateAction()).toEqual({});
    expect(await order()).toBe("pruefen\n");
  });

  it("says when the service is missing", async () => {
    await actAs("admin");
    vi.stubEnv("UPDATE_DIR", "");
    expect(await checkForUpdateAction()).toEqual({
      error: "Der Update-Dienst ist auf diesem Server nicht eingerichtet.",
    });
  });
});

describe("startUpdateAction", () => {
  it("orders the update and notes who did", async () => {
    await actAs("admin");
    expect(await startUpdateAction(NEWEST)).toEqual({});
    expect(await order()).toBe(`aktualisieren ${NEWEST}\n`);
    const [entry] = await listSystemLogEntries(db);
    expect(entry).toMatchObject({
      kind: "aktualisierung-angefordert",
      text: "Update auf bbbbbbb beauftragt",
    });
    expect(entry.actor).toMatch(/^u-/);
  });

  it("refuses an admin session without a second factor", async () => {
    state.token = await signIn(db, "admin");
    expect(await startUpdateAction(NEWEST)).toEqual({
      error:
        "Aktualisieren nur nach Anmeldung mit zweitem Faktor. Bitte ab- und neu anmelden.",
    });
    await expect(order()).rejects.toMatchObject({ code: "ENOENT" });
    expect(await listSystemLogEntries(db)).toEqual([]);
  });
});
