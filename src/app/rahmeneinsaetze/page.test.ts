import { beforeEach, vi } from "vitest";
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

import { describe, expect, it } from "vitest";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { enterLageansicht } from "@/server/events/frame-operation-presence";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { closeIncident, createIncident } from "@/server/incidents/incidents";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import { assignAsAssistant, signIn } from "@/test/sign-in";
import FrameOperationsPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresLogin(FrameOperationsPage, { actAs });

/** Die Rahmeneinsätze, die die Übersicht zeigt, und ob sie das Führen anbietet. */
async function overview() {
  const page = (await FrameOperationsPage()) as {
    props: {
      children: {
        props: { frameOperations: { name: string }[]; canLead: boolean };
      };
    };
  };
  const { frameOperations, canLead } = page.props.children.props;
  return { names: frameOperations.map((o) => o.name), canLead };
}

describe("FrameOperationsPage", () => {
  it("tells only admins that What3Words is not set up", async () => {
    vi.stubEnv("W3W_API_KEY", "");
    const what3wordsProblem = async () =>
      (
        (await FrameOperationsPage()) as {
          props: { children: { props: { what3wordsProblem: string | null } } };
        }
      ).props.children.props.what3wordsProblem;

    await actAs("admin");
    expect(await what3wordsProblem()).toMatch(
      /What3Words ist nicht eingerichtet/,
    );
    await actAs("fuehrung");
    expect(await what3wordsProblem()).toBeNull();
    vi.stubEnv("W3W_API_KEY", "SECRET42");
    await actAs("admin");
    expect(await what3wordsProblem()).toBeNull();
    vi.unstubAllEnvs();
  });

  it("names the open Einsätze of each Rahmeneinsatz for its confirmation of closing", async () => {
    const a = await insertFrameOperation(db, { name: "A", description: null });
    await createIncident(db, {
      frameOperationId: a.id,
      title: "Läufer",
      actor: "anna",
    });
    const closed = await createIncident(db, {
      frameOperationId: a.id,
      title: "Alt",
      actor: "anna",
    });
    await closeIncident(db, { id: closed.id, actor: "anna" });
    await createIncident(db, {
      frameOperationId: a.id,
      title: "Kreislauf",
      actor: "anna",
    });
    await actAs("fuehrung");

    const page = (await FrameOperationsPage()) as {
      props: {
        children: {
          props: { frameOperations: { openIncidents?: string[] }[] };
        };
      };
    };
    expect(page.props.children.props.frameOperations[0].openIncidents).toEqual([
      "E 1 Läufer",
      "E 3 Kreislauf",
    ]);
  });

  it("hands the Abschluss who lost the live connection lately", async () => {
    const db = state.db as Db;
    const a = await insertFrameOperation(db, { name: "A", description: null });
    enterLageansicht(a.id, "anna", Date.now() - 60_000)(Date.now() - 30_000);
    await actAs("fuehrung");

    const page = (await FrameOperationsPage()) as {
      props: {
        children: {
          props: { frameOperations: { lostConnections?: unknown[] }[] };
        };
      };
    };
    expect(
      page.props.children.props.frameOperations[0].lostConnections,
    ).toEqual([{ name: "anna", lostAt: expect.any(String) }]);
  });

  it("shows Führung every Rahmeneinsatz and offers to lead them", async () => {
    await insertFrameOperation(db, { name: "A", description: null });
    await insertFrameOperation(db, { name: "B", description: null });
    await actAs("fuehrung");
    expect(await overview()).toEqual({
      names: expect.arrayContaining(["A", "B"]),
      canLead: true,
    });
  });

  it("shows a Führungsassistenz only the Rahmeneinsätze of its Einteilung, without leading them", async () => {
    const a = await insertFrameOperation(db, { name: "A", description: null });
    await insertFrameOperation(db, { name: "B", description: null });
    await actAs("fuehrungsassistenz");
    const me = await findUserBySessionToken(db, state.token as string);
    await assignAsAssistant(db, a.id, me!.id);

    expect(await overview()).toEqual({
      names: ["A"],
      canLead: false,
    });
  });
});
