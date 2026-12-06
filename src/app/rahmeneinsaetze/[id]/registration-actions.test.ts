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
    set: () => {},
    delete: () => {},
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { authenticate } from "@/server/auth/login";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { createHelfer } from "@/server/helfer/helfer";
import {
  attendanceOf,
  createRegistrationCode,
  currentRegistrationCode,
  registerHelfer,
} from "@/server/helfer/registration";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import { INVALID_ID, NOT_A_UUID, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { liveEventsFor } from "@/test/live-events";
import { signIn, signInAs } from "@/test/sign-in";
import * as actions from "./registration-actions";

const {
  createRegistrationCodeAction,
  resolveRegistrationAction,
  revokeRegistrationCodeAction,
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

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: [
    "createRegistrationCodeAction",
    "resolveRegistrationAction",
    "revokeRegistrationCodeAction",
  ],
});

expectBadCallsRejected(
  actions,
  {
    createRegistrationCodeAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        createRegistrationCodeAction(NOT_A_UUID),
      ),
    ],
    revokeRegistrationCodeAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        revokeRegistrationCodeAction(NOT_A_UUID),
      ),
      rejects(
        "a Rahmeneinsatz without a code",
        "Es gibt keinen gültigen Registrierungs-QR.",
        (f) => revokeRegistrationCodeAction(f.frameOperationId),
      ),
    ],
    resolveRegistrationAction: [
      rejects("a non-UUID Registrierung", INVALID_ID, (f) =>
        resolveRegistrationAction(f.frameOperationId, NOT_A_UUID, true),
      ),
      rejects(
        "an unknown Registrierung",
        "Diese Registrierung wartet nicht mehr.",
        (f) =>
          resolveRegistrationAction(
            f.frameOperationId,
            "00000000-0000-0000-0000-000000000099",
            true,
          ),
      ),
      rejects("no decision", "Ungültige Entscheidung.", (f) =>
        resolveRegistrationAction(
          f.frameOperationId,
          "00000000-0000-0000-0000-000000000099",
          "ja" as never,
        ),
      ),
    ],
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  {
    createRegistrationCodeAction: "takes only the Rahmeneinsatz-ID",
    revokeRegistrationCodeAction: "takes only the Rahmeneinsatz-ID",
    resolveRegistrationAction:
      "takes a Registrierung, tested with another Rahmeneinsatz in its own file",
  },
  { db, actAs },
);

async function waitingVico(frameOperationId: string) {
  const unit = await createOrganizationalUnit(
    db(),
    { name: "OV Steinheim", kind: "ortsverein", abbreviation: "STM" },
    "chef",
  );
  await createHelfer(
    db(),
    {
      firstName: "Vico",
      lastName: "Vogelgesang",
      organizationalUnitId: unit.id,
      email: null,
    },
    "chef",
  );
  const { code } = await createRegistrationCode(db(), frameOperationId, "chef");
  await registerHelfer(db(), code, {
    firstName: "Vico",
    lastName: "Vogelgesang",
    organizationalUnitId: unit.id,
    password: "ein-gutes-langes-passwort",
  });
  return (await attendanceOf(db(), frameOperationId)).pending[0].id;
}

describe("registration actions", () => {
  it("creates and revokes the Registrierungs-QR and tells the open views", async () => {
    state.token = await signInAs(db(), "anna", "fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });

    const { events } = await liveEventsFor(op.id, async () => {
      expect(await createRegistrationCodeAction(op.id)).toEqual({});
    });
    expect(events).toBe(1);
    expect(await currentRegistrationCode(db(), op.id)).not.toBeNull();

    expect(await revokeRegistrationCodeAction(op.id)).toEqual({});
    expect(await currentRegistrationCode(db(), op.id)).toBeNull();
    expect(
      (await listLogEntries(db(), op.id)).map((e) => [e.kind, e.actor]),
    ).toEqual([
      ["registrierungscode-erzeugt", "anna"],
      ["registrierungscode-widerrufen", "anna"],
    ]);
  });

  it("confirms a waiting Registrierung", async () => {
    state.token = await signInAs(db(), "anna", "fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
    const id = await waitingVico(op.id);

    expect(await resolveRegistrationAction(op.id, id, true)).toEqual({});
    expect(
      await authenticate(
        db(),
        "STMVicoVogelgesang",
        "ein-gutes-langes-passwort",
      ),
    ).not.toBeNull();
  });

  it("refuses a Registrierung of another Rahmeneinsatz and changes nothing", async () => {
    state.token = await signInAs(db(), "anna", "fuehrung");
    const a = await insertFrameOperation(db(), {
      name: "A",
      description: null,
    });
    const b = await insertFrameOperation(db(), {
      name: "B",
      description: null,
    });
    const id = await waitingVico(a.id);

    expect(await resolveRegistrationAction(b.id, id, true)).toEqual({
      error: "Diese Registrierung wartet nicht mehr.",
    });
    expect((await attendanceOf(db(), a.id)).pending).toHaveLength(1);
    expect(
      await authenticate(
        db(),
        "STMVicoVogelgesang",
        "ein-gutes-langes-passwort",
      ),
    ).toBeNull();
  });
});
