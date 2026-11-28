import { describe, expect, it } from "vitest";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { freshDb } from "@/test/db";
import { readAppSettings, setTwoFactorForAll } from "./app-settings";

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

describe("setTwoFactorForAll", () => {
  it("switches „2FA für alle“ and records each change, not a repeated one", async () => {
    const db = await freshDb();
    await setTwoFactorForAll(db, true, "chef");
    await setTwoFactorForAll(db, true, "chef");
    await setTwoFactorForAll(db, false, "chef");

    expect(await readAppSettings(db)).toEqual({ twoFactorForAll: false });
    expect(
      (await listSystemLogEntries(db))
        .map((e) => [e.kind, e.actor, e.text])
        .toReversed(),
    ).toEqual([
      [
        "einstellung-geändert",
        "chef",
        "Einstellung „Zwei-Faktor-Anmeldung für alle Rollen“ eingeschaltet",
      ],
      [
        "einstellung-geändert",
        "chef",
        "Einstellung „Zwei-Faktor-Anmeldung für alle Rollen“ ausgeschaltet",
      ],
    ]);
  });

  it("refuses anything but yes or no", async () => {
    const db = await freshDb();
    await expect(
      setTwoFactorForAll(db, "ja" as unknown as boolean, "chef"),
    ).rejects.toThrow(
      "„Zwei-Faktor-Anmeldung für alle Rollen“ muss ja oder nein sein.",
    );
  });
});
