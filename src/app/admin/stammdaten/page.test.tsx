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
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));
vi.mock("@/map/leaflet-adapter", async () => ({
  leafletMapAdapterFactory: (
    await import("@/map/adapter.fixtures")
  ).fakeMapAdapterFactory().factory,
}));

import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLead } from "@/test/page-checks";
import { render, screen } from "@/test/render";
import { signIn } from "@/test/sign-in";
import MasterDataPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresLead(MasterDataPage, { actAs });

describe("master data page", () => {
  it("lets an Admin set the Standardausschnitt", async () => {
    await actAs("admin");
    render(await MasterDataPage());
    expect(
      screen.getByRole("heading", { name: "Standardausschnitt" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Aktuellen Ausschnitt übernehmen" }),
    ).toBeVisible();
  });

  it("shows Führung no Standardausschnitt", async () => {
    await actAs("fuehrung");
    render(await MasterDataPage());
    expect(screen.getByRole("heading", { name: "Fahrzeuge" })).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Standardausschnitt" }),
    ).toBeNull();
  });
});
