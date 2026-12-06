import { randomUUID } from "node:crypto";
import { hashPassword } from "@/server/auth/password";
import { insertSession } from "@/server/auth/sessions";
import { insertUser, type Role } from "@/server/auth/users";
import type { Db } from "@/server/db/db";

/** Legt einen Nutzer mit gültiger Sitzung an und liefert deren Token. */
export async function signIn(db: Db, role: Role = "fuehrung"): Promise<string> {
  return signInAs(db, `u-${randomUUID().slice(0, 8)}`, role);
}

/** Wie {@link signIn}, mit dem Nutzernamen `username`. */
export async function signInAs(
  db: Db,
  username: string,
  role: Role = "fuehrung",
  options: { secondFactor?: boolean } = {},
): Promise<string> {
  const passwordHash = await hashPassword("a-very-good-password");
  const user =
    role === "helfer"
      ? await insertHelferUser(db, username, passwordHash)
      : await insertUser(db, { username, passwordHash, role });
  const token = randomUUID();
  await insertSession(db, {
    token,
    userId: user.id,
    expiresAt: new Date(Date.now() + 3_600_000),
    secondFactor: options.secondFactor,
  });
  return token;
}

/** Wie {@link signIn}, mit einer Sitzung, die mit zweitem Faktor entstand. */
export async function signInWithSecondFactor(
  db: Db,
  role: Role = "fuehrung",
): Promise<string> {
  return signInAs(db, `u-${randomUUID().slice(0, 8)}`, role, {
    secondFactor: true,
  });
}

/** Ein Helfer braucht Vor-, Nachname und Gliederung (Migration 085). */
async function insertHelferUser(
  db: Db,
  username: string,
  passwordHash: string,
): Promise<{ id: string }> {
  const unitId = randomUUID();
  await db.query(
    `INSERT INTO organizational_units (id, name, kind) VALUES ($1, $2, 'ortsverein')`,
    [unitId, `OV ${unitId}`],
  );
  const id = randomUUID();
  await db.query(
    `INSERT INTO users (id, username, password_hash, role, first_name, last_name, organizational_unit_id)
     VALUES ($1, $2, $3, 'helfer', 'Hanna', 'Helfer', $4)`,
    [id, username, passwordHash, unitId],
  );
  return { id };
}
