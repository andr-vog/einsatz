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

import { DashboardWaiting } from "@/dashboard/DashboardWaiting";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import DashboardWartetPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresLogin(DashboardWartetPage, { actAs });

describe("Dashboard-Fenster without Rahmeneinsatz", () => {
  it("waits for the main window and knows what runs", async () => {
    await actAs("fuehrung");
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const page = (await DashboardWartetPage()) as {
      type: unknown;
      props: { running: { id: string }[] };
    };
    expect(page.type).toBe(DashboardWaiting);
    expect(page.props.running.map((o) => o.id)).toEqual([op.id]);
  });

  it("shows a Führungsassistenz only the Rahmeneinsätze of its Einteilung", async () => {
    await actAs("fuehrungsassistenz");
    await createFrameOperation(db, { name: "Stadtlauf" });
    const page = (await DashboardWartetPage()) as {
      props: { running: { name: string }[] };
    };
    expect(page.props.running.map((o) => o.name)).toEqual([
      expect.stringMatching(/^Anderswo /),
    ]);
  });
});
