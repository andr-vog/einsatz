import { describe, expect, it } from "vitest";
import type { MapView } from "@/map/view";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { freshDb } from "@/test/db";
import {
  readAppSettings,
  setOrganizationDefaultView,
  setTwoFactorForAll,
} from "./app-settings";

describe("readAppSettings", () => {
  it("starts without „2FA für alle“", async () => {
    const db = await freshDb();
    expect(await readAppSettings(db)).toMatchObject({ twoFactorForAll: false });
  });

  it("starts without a Standardausschnitt", async () => {
    const db = await freshDb();
    expect(await readAppSettings(db)).toMatchObject({ defaultView: null });
  });

  it("reads what is stored", async () => {
    const db = await freshDb();
    await db.query(
      `UPDATE app_settings SET two_factor_for_all = true,
        default_view = '{"lat": 48.9, "lng": 9.3, "zoom": 13}'`,
    );
    expect(await readAppSettings(db)).toEqual({
      twoFactorForAll: true,
      defaultView: { lat: 48.9, lng: 9.3, zoom: 13 },
    });
  });
});

describe("setTwoFactorForAll", () => {
  it("switches „2FA für alle“ and records each change, not a repeated one", async () => {
    const db = await freshDb();
    await setTwoFactorForAll(db, true, "chef");
    await setTwoFactorForAll(db, true, "chef");
    await setTwoFactorForAll(db, false, "chef");

    expect(await readAppSettings(db)).toMatchObject({
      twoFactorForAll: false,
    });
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

describe("setOrganizationDefaultView", () => {
  it("stores the Standardausschnitt and records each change, not a repeated one", async () => {
    const db = await freshDb();
    await setOrganizationDefaultView(
      db,
      { lat: 48.98412345, lng: 9.28765432, zoom: 12 },
      "chef",
    );
    await setOrganizationDefaultView(
      db,
      { lat: 48.98412345, lng: 9.28765432, zoom: 12 },
      "chef",
    );
    await setOrganizationDefaultView(
      db,
      { lat: 49, lng: 9.5, zoom: 10 },
      "chef",
    );

    expect((await readAppSettings(db)).defaultView).toEqual({
      lat: 49,
      lng: 9.5,
      zoom: 10,
    });
    expect(
      (await listSystemLogEntries(db))
        .map((e) => [e.kind, e.actor, e.text])
        .toReversed(),
    ).toEqual([
      [
        "einstellung-geändert",
        "chef",
        "Einstellung „Standardausschnitt“ auf 48.98412, 9.28765, Zoom 12 gesetzt",
      ],
      [
        "einstellung-geändert",
        "chef",
        "Einstellung „Standardausschnitt“ auf 49.00000, 9.50000, Zoom 10 gesetzt",
      ],
    ]);
  });

  it("keeps nothing but lat, lng and zoom", async () => {
    const db = await freshDb();
    await setOrganizationDefaultView(
      db,
      { lat: 49, lng: 9.5, zoom: 10, extra: "x" } as unknown as MapView,
      "chef",
    );
    expect((await readAppSettings(db)).defaultView).toEqual({
      lat: 49,
      lng: 9.5,
      zoom: 10,
    });
  });

  it.each([
    ["no view", null, "Der Kartenausschnitt ist ungültig."],
    [
      "a latitude of 91",
      { lat: 91, lng: 9, zoom: 12 },
      "Ungültige Koordinaten.",
    ],
    ["a zoom of 20", { lat: 49, lng: 9, zoom: 20 }, "Ungültige Zoomstufe."],
  ])("refuses %s and records nothing", async (_name, view, message) => {
    const db = await freshDb();
    await expect(
      setOrganizationDefaultView(db, view as unknown as MapView, "chef"),
    ).rejects.toThrow(message);
    expect((await readAppSettings(db)).defaultView).toBeNull();
    expect(await listSystemLogEntries(db)).toEqual([]);
  });
});
