import { afterEach, describe, expect, it, vi } from "vitest";
import { getPatientDb, patientRecordsEnabled } from "./patient-db";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("patientRecordsEnabled", () => {
  it("is off without PATIENT_DATABASE_URL", () => {
    vi.stubEnv("PATIENT_DATABASE_URL", "");
    expect(patientRecordsEnabled()).toBe(false);
  });

  it("is on with PATIENT_DATABASE_URL", () => {
    vi.stubEnv(
      "PATIENT_DATABASE_URL",
      "postgres://einsatz_patient:pw@db:5432/einsatz",
    );
    expect(patientRecordsEnabled()).toBe(true);
  });
});

describe("getPatientDb", () => {
  it("refuses while the Patientenprotokoll is not set up, instead of falling back to DATABASE_URL", () => {
    vi.stubEnv("PATIENT_DATABASE_URL", "");
    vi.stubEnv("DATABASE_URL", "postgres://einsatz:pw@db:5432/einsatz");
    expect(() => getPatientDb()).toThrow(/PATIENT_DATABASE_URL/);
  });
});
