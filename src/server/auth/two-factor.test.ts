import { describe, expect, it } from "vitest";
import { freshDb } from "@/test/db";
import { twoFactorRequired } from "./two-factor";

describe("twoFactorRequired", () => {
  it("is required for Admin and Führung, for Mitarbeit only with „2FA für alle“", async () => {
    const db = await freshDb();
    expect(await twoFactorRequired(db, "admin")).toBe(true);
    expect(await twoFactorRequired(db, "fuehrung")).toBe(true);
    expect(await twoFactorRequired(db, "mitarbeit")).toBe(false);

    await db.query("UPDATE app_settings SET two_factor_for_all = true");

    expect(await twoFactorRequired(db, "mitarbeit")).toBe(true);
  });
});
