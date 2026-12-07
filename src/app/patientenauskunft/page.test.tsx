import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  keys: undefined as unknown,
  token: undefined as string | undefined,
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("@/server/patient-records/patient-db", () => ({
  getPatientDb: () => state.db,
  patientRecordsEnabled: () => true,
}));
vi.mock("@/server/patient-records/key-store", async (original) => ({
  ...(await original<object>()),
  patientKeyStore: () => state.keys,
}));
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
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));

import type { ReactElement } from "react";
import { PatientSecondFactorRequired } from "@/patient-records/DevicePages";
import { DisclosureSearch } from "@/patient-records/DisclosureSearch";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import { testKeyStore } from "@/test/patient-device";
import { signIn, signInWithSecondFactor } from "@/test/sign-in";
import { searchPatientRecordsAction } from "./actions";
import Page from "./page";

const db = () => state.db as Db;

beforeEach(async () => {
  state.db = await freshDb();
  state.keys = testKeyStore();
  state.token = undefined;
});

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous"
      ? undefined
      : await signInWithSecondFactor(db(), caller);
};

expectPageRequiresLogin(Page, { actAs, refuses: ["fuehrungsassistenz"] });

/** Das erste Element eines Baums mit dem Typ `type`. */
function find(node: unknown, type: unknown): ReactElement | null {
  if (!node || typeof node !== "object") return null;
  const element = node as ReactElement<{ children?: unknown }>;
  if (element.type === type) return element;
  const children = element.props?.children;
  for (const child of Array.isArray(children) ? children : [children]) {
    const found = find(child, type);
    if (found) return found;
  }
  return null;
}

describe("Patientenauskunft", () => {
  it("offers admin and Führung the search", async () => {
    for (const role of ["admin", "fuehrung"] as const) {
      await actAs(role);
      const search = find(await Page(), DisclosureSearch);
      expect(search?.props).toEqual({ onSearch: searchPatientRecordsAction });
    }
  });

  it("shows a session without second factor nothing", async () => {
    state.token = await signIn(db(), "fuehrung");
    expect(((await Page()) as ReactElement).type).toBe(
      PatientSecondFactorRequired,
    );
  });
});
