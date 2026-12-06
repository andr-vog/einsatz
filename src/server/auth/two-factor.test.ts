import { afterEach, describe, expect, it, vi } from "vitest";
import { freshDb } from "@/test/db";
import { twoFactorRequired } from "./two-factor";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("twoFactorRequired", () => {
  it("is required for Admin and Führung, for Mitarbeit only with „2FA für alle“", async () => {
    const db = await freshDb();
    expect(await twoFactorRequired(db, "admin")).toBe(true);
    expect(await twoFactorRequired(db, "fuehrung")).toBe(true);
    expect(await twoFactorRequired(db, "mitarbeit")).toBe(false);

    await db.query("UPDATE app_settings SET two_factor_for_all = true");

    expect(await twoFactorRequired(db, "mitarbeit")).toBe(true);
  });

  it("is required for every role once the Patientenprotokoll is set up (Spezifikation 20, Entscheidung 18)", async () => {
    const db = await freshDb();
    vi.stubEnv(
      "PATIENT_DATABASE_URL",
      "postgres://einsatz_patient:pw@localhost/einsatz",
    );
    for (const role of [
      "admin",
      "fuehrung",
      "mitarbeit",
      "einsatzleiter_mobil",
    ] as const) {
      expect(await twoFactorRequired(db, role), role).toBe(true);
    }
  });

  it("is never required for Helfer (Spezifikation 24)", async () => {
    const db = await freshDb();
    vi.stubEnv(
      "PATIENT_DATABASE_URL",
      "postgres://einsatz_patient:pw@localhost/einsatz",
    );
    await db.query("UPDATE app_settings SET two_factor_for_all = true");
    expect(await twoFactorRequired(db, "helfer")).toBe(false);
  });
});
