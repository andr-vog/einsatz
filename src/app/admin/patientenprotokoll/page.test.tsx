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

import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresAdmin } from "@/test/page-checks";
import { render, screen } from "@/test/render";
import { signIn } from "@/test/sign-in";
import PatientRecordTemplatesPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  vi.unstubAllEnvs();
});

expectPageRequiresAdmin(PatientRecordTemplatesPage, { actAs });

describe("Patientenprotokoll page", () => {
  it("lists the template of every Protokollart and the shared settings", async () => {
    await actAs("admin");
    render(await PatientRecordTemplatesPage());
    for (const [label, kind] of [
      ["Einfaches Ereignis", "einfaches-ereignis"],
      ["Kleines Protokoll", "kleines-protokoll"],
      ["Verzichtserklärung", "verzichtserklaerung"],
      ["Patientenprotokoll", "patientenprotokoll"],
    ]) {
      expect(screen.getByRole("link", { name: label })).toHaveAttribute(
        "href",
        `/admin/patientenprotokoll/${kind}`,
      );
    }
    expect(
      screen.getByRole("textbox", { name: "Name der Organisation" }),
    ).toHaveValue(
      "DRK-Kreisverband Ludwigsburg e.V. und seine angeschlossenen Einsatzeinheiten und Ortsvereine",
    );
    expect(screen.getByRole("heading", { name: "Statistik" })).toBeVisible();
    expect(
      screen.getByRole("textbox", { name: "Name von Zeile 2" }),
    ).toHaveValue("Behandlung liegend");
  });

  it("says when the Patientenprotokoll is not set up yet", async () => {
    vi.stubEnv("PATIENT_DATABASE_URL", "");
    await actAs("admin");
    render(await PatientRecordTemplatesPage());
    expect(screen.getByText("Noch nicht eingerichtet")).toBeVisible();
  });

  it("does not warn once it is set up", async () => {
    vi.stubEnv("PATIENT_DATABASE_URL", "postgres://p:p@db/einsatz");
    await actAs("admin");
    render(await PatientRecordTemplatesPage());
    expect(screen.queryByText("Noch nicht eingerichtet")).toBeNull();
  });
});
