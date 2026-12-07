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
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { findUserBySessionToken } from "@/server/auth/sessions";
import {
  insertFrameOperation,
  setFrameOperationStatus,
} from "@/server/frame-operations/frame-operations";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import { assignAsAssistant, signIn } from "@/test/sign-in";
import Uebersicht from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresLogin(Uebersicht, { actAs });

async function start() {
  const page = (await Uebersicht()) as {
    props: {
      children: {
        props: {
          running: { name: string }[];
          canLead: boolean;
          isAdmin: boolean;
          adminNotices?: unknown;
        };
      };
    };
  };
  const { running, canLead, isAdmin, adminNotices } = page.props.children.props;
  return { names: running.map((o) => o.name), canLead, isAdmin, adminNotices };
}

describe("Übersicht", () => {
  it("lists the running and prepared Einsätze, not the closed ones, and lets Führung lead", async () => {
    await insertFrameOperation(db, { name: "Marathon", description: null });
    await insertFrameOperation(db, {
      name: "Brand",
      description: null,
      kind: "single",
    });
    await insertFrameOperation(db, {
      name: "Weihnachtsmarkt",
      description: null,
      status: "planned",
    });
    const closed = await insertFrameOperation(db, {
      name: "Vorbei",
      description: null,
    });
    await setFrameOperationStatus(db, closed.id, "closed");
    await actAs("fuehrung");

    const { names, canLead } = await start();

    expect(names.sort()).toEqual(["Brand", "Marathon", "Weihnachtsmarkt"]);
    expect(canLead).toBe(true);
  });

  it("shows a Führungsassistenz only the Einsätze of its Einteilung, without leading", async () => {
    const mine = await insertFrameOperation(db, {
      name: "Brand",
      description: null,
      kind: "single",
    });
    await insertFrameOperation(db, { name: "Marathon", description: null });
    await actAs("fuehrungsassistenz");
    const me = await findUserBySessionToken(db, state.token as string);
    await assignAsAssistant(db, mine.id, me!.id);

    expect(await start()).toEqual({
      names: [expect.stringMatching(/^Anderswo /), "Brand"],
      canLead: false,
      isAdmin: false,
      adminNotices: null,
    });
  });

  it("offers only an admin the Datenversorgung", async () => {
    await actAs("fuehrung");
    expect((await start()).isAdmin).toBe(false);
    await actAs("admin");
    expect((await start()).isAdmin).toBe(true);
  });

  it("reminds an admin without a passkey to add one", async () => {
    await actAs("admin");

    expect((await start()).adminNotices).toEqual({
      locked: [],
      ownPasskeyMissing: true,
      setupLinksUsed: [],
    });
  });
});
