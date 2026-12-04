import { describe, expect, it } from "vitest";
import { maintenanceDatabase } from "./database-urls";

describe("maintenanceDatabase", () => {
  it("uses DATABASE_URL alone when no separate migration role is set", () => {
    expect(
      maintenanceDatabase({ DATABASE_URL: "postgres://einsatz:pw@db/einsatz" }),
    ).toEqual({ url: "postgres://einsatz:pw@db/einsatz", runtimeRole: null });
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
});
