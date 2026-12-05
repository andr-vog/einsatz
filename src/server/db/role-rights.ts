import type { Queryable } from "./db";

/** Was eine Rolle der Datenbank über Lesen und Schreiben hinaus kann. */
export interface RoleRights {
  /** Die Rolle der Verbindung (`current_user`). */
  role: string;
  /** Superuser: Bei ihm prüft die Datenbank kein Recht. */
  superuser: boolean;
  /**
   * Eigentümer der Datenbank, der Schemata `public` oder `patient` oder von
   * etwas darin: kann Tabellen ändern und Schutz-Trigger entfernen.
   */
  owner: boolean;
  /** Kommt an das Schema `patient` und damit an die Patientenprotokolle. */
  patientSchema: boolean;
}

/**
 * Die Rechte der Rolle, mit der `db` verbunden ist, so wie die Datenbank sie
 * führt. Die URLs nennen nur Namen; ob die Laufzeit-Rolle wirklich kein
 * Eigentümer ist und nicht an die Patientenprotokolle kommt (Spezifikation 20,
 * Voraussetzung 3), steht im Katalog.
 *
 * Mitgliedschaft zählt wie die Rolle selbst, auch ohne Vererbung: Wer per
 * `SET ROLE` wechseln oder sich die Rolle selbst geben darf, kann, was sie
 * kann.
 */
export async function roleRights(db: Queryable): Promise<RoleRights> {
  const { rows } = await db.query<RoleRights>(
    `WITH owners AS (
       SELECT c.relowner AS owner
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname IN ('public', 'patient')
       UNION
       SELECT p.proowner
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'patient')
       UNION
       SELECT n.nspowner FROM pg_namespace n
        WHERE n.nspname IN ('public', 'patient')
       UNION
       SELECT d.datdba FROM pg_database d
        WHERE d.datname = current_database()
     )
     SELECT current_user::text AS role,
            (SELECT r.rolsuper FROM pg_roles r
              WHERE r.rolname = current_user) AS superuser,
            EXISTS (
              SELECT 1 FROM owners o
               WHERE pg_has_role(current_user, o.owner, 'MEMBER')
            ) AS owner,
            EXISTS (
              SELECT 1 FROM pg_roles r
                JOIN pg_namespace n ON n.nspname = 'patient'
               WHERE has_schema_privilege(r.oid, n.oid, 'USAGE')
                 AND pg_has_role(current_user, r.oid, 'MEMBER')
            ) AS "patientSchema"`,
  );
  return rows[0];
}
