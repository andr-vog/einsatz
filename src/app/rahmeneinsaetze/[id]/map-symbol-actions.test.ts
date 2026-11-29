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

import { assignMember } from "@/server/auth/frame-operation-members";
import { findUserByUsername } from "@/server/auth/users";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { listMapSymbols } from "@/server/mapsymbols/map-symbols";
import { assignTraccarDevice } from "@/server/traccar/traccar-assignments";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import {
  type Bad,
  INVALID_ID,
  idCalls,
  NOT_A_UUID,
  rejects,
  text,
  tooLong,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn, signInAs } from "@/test/sign-in";
import * as actions from "./map-symbol-actions";

const {
  deleteMapSymbolAction,
  moveMapSymbolAction,
  placeMapSymbolAction,
  updateMapSymbolCompositionAction,
} = actions;

const NOT_FOUND = "Kartenzeichen nicht gefunden.";
const INVALID_COMPOSITION = "Ungültige Zeichen-Komposition.";
const INVALID_COORDINATES = "Ungültige Koordinaten.";

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous" ? undefined : await signIn(state.db as Db, caller);
};
const db = () => state.db as Db;

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
});

expectEveryActionRequiresLogin(actions, { actAs });

expectBadCallsRejected(
  actions,
  {
    placeMapSymbolAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        placeMapSymbolAction(NOT_A_UUID, { text: "A" }, 50, 8),
      ),
      rejects("a composition of null", INVALID_COMPOSITION, (f) =>
        placeMapSymbolAction(f.frameOperationId, null as Bad, 50, 8),
      ),
      rejects("a composition as text", INVALID_COMPOSITION, (f) =>
        placeMapSymbolAction(f.frameOperationId, "A" as Bad, 50, 8),
      ),
      rejects("lat as text", INVALID_COORDINATES, (f) =>
        placeMapSymbolAction(f.frameOperationId, { text: "A" }, "50" as Bad, 8),
      ),
      rejects("lng of null", INVALID_COORDINATES, (f) =>
        placeMapSymbolAction(
          f.frameOperationId,
          { text: "A" },
          50,
          null as Bad,
        ),
      ),
      rejects("a Bezeichnung of 201", tooLong("Die Bezeichnung", "200"), (f) =>
        placeMapSymbolAction(f.frameOperationId, { text: text(201) }, 50, 8),
      ),
      rejects("an axis of 201", INVALID_COMPOSITION, (f) =>
        placeMapSymbolAction(f.frameOperationId, { einheit: text(201) }, 50, 8),
      ),
    ],
    moveMapSymbolAction: [
      ...idCalls("symbolId", (op, id) => moveMapSymbolAction(op, id, 50, 8)),
      rejects("lat of null", INVALID_COORDINATES, (f) =>
        moveMapSymbolAction(f.frameOperationId, f.symbolId, null as Bad, 8),
      ),
      rejects("lng as text", INVALID_COORDINATES, (f) =>
        moveMapSymbolAction(f.frameOperationId, f.symbolId, 50, "8" as Bad),
      ),
    ],
    updateMapSymbolCompositionAction: [
      ...idCalls("symbolId", (op, id) =>
        updateMapSymbolCompositionAction(op, id, { text: "B" }),
      ),
      rejects("a composition of null", INVALID_COMPOSITION, (f) =>
        updateMapSymbolCompositionAction(
          f.frameOperationId,
          f.symbolId,
          null as Bad,
        ),
      ),
      rejects("a composition as text", INVALID_COMPOSITION, (f) =>
        updateMapSymbolCompositionAction(
          f.frameOperationId,
          f.symbolId,
          "A" as Bad,
        ),
      ),
      rejects("a Bezeichnung of 201", tooLong("Die Bezeichnung", "200"), (f) =>
        updateMapSymbolCompositionAction(f.frameOperationId, f.symbolId, {
          text: text(201),
        }),
      ),
    ],
    deleteMapSymbolAction: idCalls("symbolId", deleteMapSymbolAction),
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  {
    placeMapSymbolAction: "takes only the Rahmeneinsatz-ID",
    moveMapSymbolAction: {
      error: NOT_FOUND,
      call: (a, b) => moveMapSymbolAction(b, a.symbolId, 50, 8),
    },
    updateMapSymbolCompositionAction: {
      error: NOT_FOUND,
      call: (a, b) =>
        updateMapSymbolCompositionAction(b, a.symbolId, { text: "neu" }),
    },
    deleteMapSymbolAction: {
      error: NOT_FOUND,
      call: (a, b) => deleteMapSymbolAction(b, a.symbolId),
    },
  },
  { db, actAs },
);

describe("deleteMapSymbolAction", () => {
  it("records who released a Traccar device by deleting its Kartenzeichen", async () => {
    state.token = await signInAs(db(), "anna");
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
    const placed = await placeMapSymbolAction(op.id, { text: "RTW 1" }, 50, 8);
    expect(placed).toEqual({});
    const [symbol] = await listMapSymbols(db(), op.id);
    await assignTraccarDevice(
      db(),
      op.id,
      symbol.id,
      { id: 7, name: "GPS" },
      "berta",
    );

    expect(await deleteMapSymbolAction(op.id, symbol.id)).toEqual({});

    const [, released] = await listLogEntries(db(), op.id);
    expect(released).toMatchObject({ kind: "traccar-gelöst", actor: "anna" });
  });

  it("lets Mitarbeit delete a Kartenzeichen, but not one that follows a Traccar-Gerät", async () => {
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
    state.token = await signInAs(db(), "dora", "mitarbeit");
    const dora = await findUserByUsername(db(), "dora");
    await assignMember(db(), op.id, dora!.id, "anna");
    await placeMapSymbolAction(op.id, { text: "RTW 1" }, 50, 8);
    await placeMapSymbolAction(op.id, { text: "Zelt" }, 50, 8);
    const [rtw, zelt] = await listMapSymbols(db(), op.id);
    await assignTraccarDevice(
      db(),
      op.id,
      rtw.id,
      { id: 7, name: "GPS" },
      "anna",
    );

    expect(await deleteMapSymbolAction(op.id, rtw.id)).toEqual({
      error:
        "Ein Kartenzeichen mit Traccar-Gerät dürfen nur Führung und Admin löschen.",
    });
    expect(await deleteMapSymbolAction(op.id, zelt.id)).toEqual({});
    expect((await listMapSymbols(db(), op.id)).map((s) => s.id)).toEqual([
      rtw.id,
    ]);
  });
});
