import { describe, expect, it } from "vitest";
import { databaseTlsFindings } from "./database-tls";

const TLS = "?sslmode=verify-full&sslrootcert=/etc/einsatz/db-ca/ca.crt";
const remote = {
  NODE_ENV: "production",
  DATABASE_URL: `postgres://einsatz_app:pw@db:5432/einsatz${TLS}`,
  MIGRATION_DATABASE_URL: `postgres://einsatz:geheim@db:5432/einsatz${TLS}`,
};
const withPatient = {
  ...remote,
  PATIENT_DATABASE_URL: `postgres://einsatz_patient:geheim2@db:5432/einsatz${TLS}`,
};

describe("databaseTlsFindings", () => {
  it("finds nothing when every URL uses TLS", () => {
    expect(databaseTlsFindings(remote)).toEqual({
      refusal: null,
      warnings: [],
    });
    expect(databaseTlsFindings(withPatient)).toEqual({
      refusal: null,
      warnings: [],
    });
  });

  it.each(["DATABASE_URL", "MIGRATION_DATABASE_URL"] as const)(
    "warns about %s without TLS over the network, without the password",
    (name) => {
      const { refusal, warnings } = databaseTlsFindings({
        ...remote,
        [name]: remote[name].replace(TLS, ""),
      });

      expect(refusal).toBeNull();
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(new RegExp(`^${name} nutzt kein TLS`));
      expect(warnings[0]).toMatch(/sslmode=verify-full/);
      expect(warnings[0]).not.toMatch(/geheim|pw/);
    },
  );

  it.each([
    ["sslmode=disable", "postgres://app:x@db/einsatz?sslmode=disable"],
    ["sslmode=prefer", "postgres://app:x@db/einsatz?sslmode=prefer"],
  ])("counts %s as no TLS", (_, url) => {
    expect(
      databaseTlsFindings({ NODE_ENV: "production", DATABASE_URL: url })
        .warnings,
    ).toHaveLength(1);
  });

  it.each([
    [
      "encryption without verification",
      "postgres://app:x@db/e?sslmode=require",
    ],
    ["the same machine", "postgres://app:x@localhost:5432/einsatz"],
    ["a Unix socket", "postgres://app:x@/einsatz?host=/run/postgresql"],
    ["a URL that is none", "kaputt"],
    ["no URL", undefined],
  ])("finds nothing with %s", (_, url) => {
    expect(
      databaseTlsFindings({ NODE_ENV: "production", DATABASE_URL: url }),
    ).toEqual({ refusal: null, warnings: [] });
  });

  it("finds nothing outside production", () => {
    expect(
      databaseTlsFindings({
        NODE_ENV: "development",
        DATABASE_URL: "postgres://app:x@db/einsatz",
        PATIENT_DATABASE_URL: "postgres://patient:x@db/einsatz",
      }),
    ).toEqual({ refusal: null, warnings: [] });
  });

  describe("with the Patientenprotokoll (PATIENT_DATABASE_URL)", () => {
    it.each([
      "DATABASE_URL",
      "MIGRATION_DATABASE_URL",
      "PATIENT_DATABASE_URL",
    ] as const)(
      "refuses %s without TLS instead of warning, without the password",
      (name) => {
        const { refusal, warnings } = databaseTlsFindings({
          ...withPatient,
          [name]: withPatient[name].replace(TLS, ""),
        });

        expect(refusal).toMatch(new RegExp(`^${name} ohne TLS.*Pflicht`));
        expect(refusal).not.toMatch(/geheim|pw/);
        expect(warnings).toEqual([]);
      },
    );

    it("names every URL without TLS at once", () => {
      expect(
        databaseTlsFindings({
          ...withPatient,
          DATABASE_URL: withPatient.DATABASE_URL.replace(TLS, ""),
          MIGRATION_DATABASE_URL: withPatient.MIGRATION_DATABASE_URL.replace(
            TLS,
            "",
          ),
        }).refusal,
      ).toMatch(/^DATABASE_URL, MIGRATION_DATABASE_URL ohne TLS/);
    });

    it("warns when a URL encrypts without checking the server's certificate", () => {
      const { refusal, warnings } = databaseTlsFindings({
        ...withPatient,
        MIGRATION_DATABASE_URL:
          "postgres://einsatz:geheim@db:5432/einsatz?sslmode=no-verify",
      });

      expect(refusal).toBeNull();
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(
        /^MIGRATION_DATABASE_URL mit sslmode=no-verify.*verify-full/,
      );
      expect(warnings[0]).not.toMatch(/geheim|pw/);
    });

    it("accepts the app's two URLs alone, as the app sees them without the owner's", () => {
      const { MIGRATION_DATABASE_URL: _, ...app } = withPatient;
      expect(databaseTlsFindings(app)).toEqual({ refusal: null, warnings: [] });
    });
  });
});
