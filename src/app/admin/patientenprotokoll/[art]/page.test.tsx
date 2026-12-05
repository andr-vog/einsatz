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
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));

import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresAdmin } from "@/test/page-checks";
import { render, screen } from "@/test/render";
import { signIn } from "@/test/sign-in";
import PatientRecordTemplatePage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

const props = (art: string) => ({ params: Promise.resolve({ art }) });

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresAdmin(PatientRecordTemplatePage, {
  actAs,
  props: () => props("patientenprotokoll"),
});

describe("Vorlage page", () => {
  it("edits the template of the Protokollart, starting from Fassung 1", async () => {
    await actAs("admin");
    render(await PatientRecordTemplatePage(props("verzichtserklaerung")));
    expect(
      screen.getByRole("heading", { name: "Vorlage Verzichtserklärung" }),
    ).toBeVisible();
    expect(screen.getByText(/Veröffentlicht: Fassung 1/)).toBeVisible();
    expect(
      screen.getByRole("textbox", { name: "Beschriftung von „Zeit“" }),
    ).toBeVisible();
  });

  it("answers an unknown Protokollart with not found", async () => {
    await actAs("admin");
    await expect(
      PatientRecordTemplatePage(props("sichtung")),
    ).rejects.toMatchObject({ notFound: true });
  });
});
