import { describe, expect, it } from "vitest";
import {
  assertSeparatePatientRole,
  maintenanceDatabase,
} from "./database-urls";

describe("maintenanceDatabase", () => {
  it("uses DATABASE_URL alone when no separate migration role is set", () => {
    expect(
      maintenanceDatabase({ DATABASE_URL: "postgres://einsatz:pw@db/einsatz" }),
    ).toEqual({
      url: "postgres://einsatz:pw@db/einsatz",
      runtimeRole: null,
      patientRole: null,
    });
  });

  it("migrates as the owner and grants the runtime role of DATABASE_URL", () => {
    expect(
      maintenanceDatabase({
        DATABASE_URL: "postgres://einsatz_app:pw@db:5432/einsatz",
        MIGRATION_DATABASE_URL: "postgres://einsatz:geheim@db:5432/einsatz",
      }),
    ).toEqual({
      url: "postgres://einsatz:geheim@db:5432/einsatz",
      runtimeRole: "einsatz_app",
      patientRole: null,
    });
  });

  it("grants nothing when both name the same role", () => {
    expect(
      maintenanceDatabase({
        DATABASE_URL: "postgres://einsatz:pw@db/einsatz",
        MIGRATION_DATABASE_URL: "postgres://einsatz:pw@db/einsatz",
      }).runtimeRole,
    ).toBeNull();
  });

  it("refuses two URLs that point to different databases", () => {
    // Etwa eine Probe-Wiederherstellung, die nur DATABASE_URL umbiegt: Sie
    // darf nicht in die echte Datenbank aus MIGRATION_DATABASE_URL schreiben.
    expect(() =>
      maintenanceDatabase({
        DATABASE_URL: "postgres://einsatz:pw@db:5432/einsatz_probe",
        MIGRATION_DATABASE_URL: "postgres://einsatz:pw@db:5432/einsatz",
      }),
    ).toThrow(/dieselbe Datenbank/);
    expect(() =>
      maintenanceDatabase({
        DATABASE_URL: "postgres://einsatz_app:pw@other:5432/einsatz",
        MIGRATION_DATABASE_URL: "postgres://einsatz:pw@db:5432/einsatz",
      }),
    ).toThrow(/dieselbe Datenbank/);
  });

  it("needs DATABASE_URL", () => {
    expect(() => maintenanceDatabase({})).toThrow(/DATABASE_URL/);
  });

  describe("with PATIENT_DATABASE_URL (Patientenprotokoll)", () => {
    const separated = {
      DATABASE_URL: "postgres://einsatz_app:pw@db:5432/einsatz",
      MIGRATION_DATABASE_URL: "postgres://einsatz:geheim@db:5432/einsatz",
    };

    it("grants the patient role of PATIENT_DATABASE_URL", () => {
      expect(
        maintenanceDatabase({
          ...separated,
          PATIENT_DATABASE_URL:
            "postgres://einsatz_patient:pw2@db:5432/einsatz",
        }),
      ).toEqual({
        url: "postgres://einsatz:geheim@db:5432/einsatz",
        runtimeRole: "einsatz_app",
        patientRole: "einsatz_patient",
      });
    });

    it("needs a separate owner and runtime role, or the runtime role could read the records", () => {
      expect(() =>
        maintenanceDatabase({
          DATABASE_URL: "postgres://einsatz:pw@db:5432/einsatz",
          PATIENT_DATABASE_URL:
            "postgres://einsatz_patient:pw2@db:5432/einsatz",
        }),
      ).toThrow(/MIGRATION_DATABASE_URL/);
    });

    it("refuses the runtime or owner role as patient role", () => {
      for (const user of ["einsatz_app", "einsatz"]) {
        expect(() =>
          maintenanceDatabase({
            ...separated,
            PATIENT_DATABASE_URL: `postgres://${user}:pw@db:5432/einsatz`,
          }),
        ).toThrow(/eigene Rolle/);
      }
    });

    it("refuses a patient URL that points to another database", () => {
      expect(() =>
        maintenanceDatabase({
          ...separated,
          PATIENT_DATABASE_URL: "postgres://einsatz_patient:pw@db:5432/anders",
        }),
      ).toThrow(/dieselbe Datenbank/);
    });
  });
});

describe("assertSeparatePatientRole (the app without the owner's URL)", () => {
  const runtime = "postgres://einsatz_app:pw@db:5432/einsatz";

  it("accepts a patient role of its own on the same database", () => {
    expect(() =>
      assertSeparatePatientRole({
        DATABASE_URL: runtime,
        PATIENT_DATABASE_URL: "postgres://einsatz_patient:pw2@db:5432/einsatz",
      }),
    ).not.toThrow();
  });

  it("has nothing to check while the Patientenprotokoll is off", () => {
    expect(() =>
      assertSeparatePatientRole({ DATABASE_URL: runtime }),
    ).not.toThrow();
  });

  it.each([
    ["the runtime role", "postgres://einsatz_app:pw2@db:5432/einsatz"],
    ["no role", "postgres://db:5432/einsatz"],
  ])("refuses %s as patient role", (_, patient) => {
    expect(() =>
      assertSeparatePatientRole({
        DATABASE_URL: runtime,
        PATIENT_DATABASE_URL: patient,
      }),
    ).toThrow(/eigene Rolle/);
  });

  it("refuses a patient URL that points to another database", () => {
    expect(() =>
      assertSeparatePatientRole({
        DATABASE_URL: runtime,
        PATIENT_DATABASE_URL: "postgres://einsatz_patient:pw@db:5432/anders",
      }),
    ).toThrow(/dieselbe Datenbank/);
  });

  it("needs DATABASE_URL", () => {
    expect(() =>
      assertSeparatePatientRole({
        PATIENT_DATABASE_URL: "postgres://einsatz_patient:pw@db:5432/einsatz",
      }),
    ).toThrow(/DATABASE_URL ist nicht gesetzt/);
  });
});
