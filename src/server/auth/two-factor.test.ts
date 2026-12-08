import { afterEach, describe, expect, it, vi } from "vitest";
import { twoFactorRequired } from "./two-factor";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("twoFactorRequired", () => {
  it("is required for Admin and Führung, not for a Funktionskonto", () => {
    expect(twoFactorRequired("admin")).toBe(true);
    expect(twoFactorRequired("fuehrung")).toBe(true);
    expect(twoFactorRequired("funktion")).toBe(false);
  });

  it("is required for every role once the Patientenprotokoll is set up (Spezifikation 20, Entscheidung 18)", () => {
    vi.stubEnv(
      "PATIENT_DATABASE_URL",
      "postgres://einsatz_patient:pw@localhost/einsatz",
    );
    for (const role of ["admin", "fuehrung", "funktion"] as const) {
      expect(twoFactorRequired(role), role).toBe(true);
    }
  });

  it("is never required for Helfer (Spezifikation 24)", () => {
    vi.stubEnv(
      "PATIENT_DATABASE_URL",
      "postgres://einsatz_patient:pw@localhost/einsatz",
    );
    expect(twoFactorRequired("helfer")).toBe(false);
  });
});
