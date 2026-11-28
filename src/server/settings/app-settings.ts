import type { Queryable } from "@/server/db/db";

/** Die Einstellungen der Anwendung; vorerst nur „2FA für alle“ (Backlog 02). */
export interface AppSettings {
  twoFactorForAll: boolean;
}

export async function readAppSettings(db: Queryable): Promise<AppSettings> {
  const { rows } = await db.query<{ two_factor_for_all: boolean }>(
    "SELECT two_factor_for_all FROM app_settings",
  );
  return { twoFactorForAll: rows[0]?.two_factor_for_all ?? false };
}
