import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { emptyDb, freshDb } from "@/test/db";
import type { Db, Queryable } from "./db";
import { grantPatientAccess, grantRuntimeAccess } from "./migrations";
import { roleRights } from "./role-rights";

/** Die Verbindung `db`, aber jede Abfrage als `role`, wie nach deren Anmeldung. */
const as = (db: Db, role: string): Queryable => ({
  query<R>(text: string, params?: readonly unknown[]) {
    return db.transaction(async (tx) => {
      await tx.exec(`SET LOCAL ROLE ${role}`);
      return tx.query<R>(text, params);
    });
  },
});

/**
 * Legt für die Dauer von `test` eine Rolle an. Rollen gelten für den ganzen
 * Server, daher ein eigener Name je Lauf; am Ende geht zurück, was ihr
 * gehört, und sie verschwindet.
 */
async function withRole(
  db: Db,
  test: (role: string) => Promise<void>,
  attributes = "",
) {
  const role = `einsatz_role_${randomUUID().slice(0, 8)}`;
  await db.exec(`CREATE ROLE ${role} NOLOGIN ${attributes}`);
  try {
    await test(role);
  } finally {
    await db.exec(
      `REASSIGN OWNED BY ${role} TO CURRENT_USER; DROP OWNED BY ${role}; DROP ROLE ${role}`,
    );
  }
}

const databaseOf = async (db: Db) =>
  (await db.query<{ name: string }>("SELECT current_database() AS name"))
    .rows[0].name;

describe("roleRights", () => {
  it("finds no more than reading and writing on the runtime role the migration sets up", async () => {
    const db = await freshDb();
    await withRole(db, async (role) => {
      await grantRuntimeAccess(db, role);

      expect(await roleRights(as(db, role))).toEqual({
        role,
        superuser: false,
        owner: false,
        patientSchema: false,
      });
    });
  });

  it("sees the patient role reach the schema patient, without owning anything", async () => {
    const db = await freshDb();
    await withRole(db, async (role) => {
      await grantPatientAccess(db, role);

      expect(await roleRights(as(db, role))).toEqual({
        role,
        superuser: false,
        owner: false,
        patientSchema: true,
      });
    });
  });

  it("sees a superuser, who owns and reaches everything", async () => {
    const db = await freshDb();
    await withRole(
      db,
      async (role) => {
        expect(await roleRights(as(db, role))).toEqual({
          role,
          superuser: true,
          owner: true,
          patientSchema: true,
        });
      },
      "SUPERUSER",
    );
  });

  it.each([
    ["a table", (role: string) => `ALTER TABLE users OWNER TO ${role}`],
    [
      "a table of the Patientenprotokolle",
      (role: string) => `ALTER TABLE patient.records OWNER TO ${role}`,
    ],
    [
      "a function, whose body it could replace",
      (role: string) =>
        `ALTER FUNCTION patient.purge_expired() OWNER TO ${role}`,
    ],
    [
      "the schema patient",
      (role: string) => `ALTER SCHEMA patient OWNER TO ${role}`,
    ],
  ])("sees the owner of %s", async (_, makeOwner) => {
    const db = await freshDb();
    await withRole(db, async (role) => {
      await grantRuntimeAccess(db, role);
      await db.exec(makeOwner(role));

      expect(await roleRights(as(db, role))).toMatchObject({
        superuser: false,
        owner: true,
      });
    });
  });

  it("sees the owner of the database, who owns the schema public with it", async () => {
    const db = await freshDb();
    await withRole(db, async (role) => {
      await db.exec(
        `ALTER DATABASE "${await databaseOf(db)}" OWNER TO ${role}`,
      );

      expect(await roleRights(as(db, role))).toMatchObject({
        superuser: false,
        owner: true,
      });
    });
  });

  it.each([
    ["inherits from the owner", "INHERIT TRUE, SET FALSE"],
    ["may only switch to the owner with SET ROLE", "INHERIT FALSE, SET TRUE"],
    [
      "may only hand out the owner's role, also to itself",
      "INHERIT FALSE, SET FALSE, ADMIN TRUE",
    ],
  ])("sees a role that %s", async (_, membership) => {
    const db = await freshDb();
    await withRole(db, async (owner) => {
      await db.exec(`ALTER TABLE users OWNER TO ${owner}`);
      await withRole(db, async (role) => {
        await grantRuntimeAccess(db, role);
        await db.exec(`GRANT ${owner} TO ${role} WITH ${membership}`);

        expect(await roleRights(as(db, role))).toMatchObject({
          superuser: false,
          owner: true,
        });
      });
    });
  });

  it("sees a runtime role that could switch to the patient role", async () => {
    const db = await freshDb();
    await withRole(db, async (patient) => {
      await grantPatientAccess(db, patient);
      await withRole(db, async (role) => {
        await grantRuntimeAccess(db, role);
        await db.exec(
          `GRANT ${patient} TO ${role} WITH INHERIT FALSE, SET TRUE`,
        );

        expect(await roleRights(as(db, role))).toEqual({
          role,
          superuser: false,
          owner: false,
          patientSchema: true,
        });
      });
    });
  });

  it("sees a runtime role that reads every schema through pg_read_all_data", async () => {
    const db = await freshDb();
    await withRole(db, async (role) => {
      await grantRuntimeAccess(db, role);
      await db.exec(`GRANT pg_read_all_data TO ${role}`);

      expect(await roleRights(as(db, role))).toEqual({
        role,
        superuser: false,
        owner: false,
        patientSchema: true,
      });
    });
  });

  it("answers before the first migration, while there is no schema patient", async () => {
    const db = await emptyDb();
    await withRole(db, async (role) => {
      expect(await roleRights(as(db, role))).toEqual({
        role,
        superuser: false,
        owner: false,
        patientSchema: false,
      });
    });
  });
});
