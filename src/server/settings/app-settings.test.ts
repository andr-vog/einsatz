import { describe, expect, it } from "vitest";
import { freshDb } from "@/test/db";
import { readAppSettings } from "./app-settings";

describe("readAppSettings", () => {
  it("starts without „2FA für alle“", async () => {
    const db = await freshDb();
    expect(await readAppSettings(db)).toEqual({ twoFactorForAll: false });
  });

  it("reads what is stored", async () => {
    const db = await freshDb();
    await db.query("UPDATE app_settings SET two_factor_for_all = true");
    expect(await readAppSettings(db)).toEqual({ twoFactorForAll: true });
  });
});
