import { requireHelfer } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { findHelfer } from "@/server/helfer/helfer";
import { presenceOf } from "@/server/helfer/registration";
import { logoutAction } from "../account/actions";
import { MyService } from "./MyService";

/** „Mein Dienst“, die Startseite der Helfer (Spezifikation 24). */
export default async function MyServicePage() {
  const user = await requireHelfer();
  const db = getDb();
  const helfer = await findHelfer(db, user.id);
  const present = await presenceOf(db, user.id);
  return (
    <MyService
      displayName={helfer?.displayName ?? user.username}
      username={user.username}
      present={present.map((p) => ({ ...p, since: p.since.toISOString() }))}
      logout={logoutAction}
    />
  );
}
