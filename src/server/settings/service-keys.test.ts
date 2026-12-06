import { afterEach, describe, expect, it, vi } from "vitest";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { freshDb } from "@/test/db";
import {
  clearServiceKey,
  forgetServiceKeys,
  listServiceKeys,
  loadServiceKeys,
  serviceKey,
  setServiceKey,
} from "./service-keys";

afterEach(() => {
  vi.unstubAllEnvs();
  forgetServiceKeys();
});

describe("setServiceKey", () => {
  it("stores the key only sealed and serves it right away", async () => {
    vi.stubEnv("W3W_API_KEY", "");
    const db = await freshDb();
    await setServiceKey(db, "W3W_API_KEY", "  GEHEIM12  ", "chef");
    expect(serviceKey("W3W_API_KEY")).toBe("GEHEIM12");
    const { rows } = await db.query<{ sealed: string }>(
      "SELECT sealed FROM service_keys WHERE name = 'W3W_API_KEY'",
    );
    expect(rows[0].sealed).toMatch(/^v2:/);
    expect(rows[0].sealed).not.toContain("GEHEIM12");
  });

  it("records each change in the Systemprotokoll, never the value", async () => {
    const db = await freshDb();
    await setServiceKey(db, "TRACCAR_TOKEN", "token-1234567890", "chef");
    await clearServiceKey(db, "TRACCAR_TOKEN", "chef");
    await clearServiceKey(db, "TRACCAR_TOKEN", "chef");
    const entries = await listSystemLogEntries(db);
    expect(
      entries.map(({ kind, actor, text }) => ({ kind, actor, text })),
    ).toEqual([
      {
        kind: "einstellung-geändert",
        actor: "chef",
        text: "Schlüssel „Traccar-Token“ (TRACCAR_TOKEN) entfernt",
      },
      {
        kind: "einstellung-geändert",
        actor: "chef",
        text: "Schlüssel „Traccar-Token“ (TRACCAR_TOKEN) gesetzt",
      },
    ]);
    expect(JSON.stringify(entries)).not.toContain("token-1234567890");
  });

  it("refuses unknown keys, empty values and control characters", async () => {
    const db = await freshDb();
    await expect(
      setServiceKey(db, "DATABASE_URL" as never, "x", "chef"),
    ).rejects.toThrow("Unbekannter Schlüssel.");
    await expect(
      setServiceKey(db, "W3W_API_KEY", "  ", "chef"),
    ).rejects.toThrow("„What3Words-API-Schlüssel“ darf nicht leer sein.");
    await expect(
      setServiceKey(db, "W3W_API_KEY", 42 as never, "chef"),
    ).rejects.toThrow("„What3Words-API-Schlüssel“ darf nicht leer sein.");
    await expect(
      setServiceKey(db, "W3W_API_KEY", "ab\ncd", "chef"),
    ).rejects.toThrow("„What3Words-API-Schlüssel“ enthält Steuerzeichen.");
    await expect(
      setServiceKey(db, "W3W_API_KEY", "x".repeat(2001), "chef"),
    ).rejects.toThrow(
      "„What3Words-API-Schlüssel“ darf höchstens 2000 Zeichen lang sein.",
    );
  });

  it("takes only a plain base URL for Traccar", async () => {
    vi.stubEnv("TRACCAR_URL", "");
    const db = await freshDb();
    await expect(
      setServiceKey(db, "TRACCAR_URL", "traccar.example.org", "chef"),
    ).rejects.toThrow("TRACCAR_URL ist keine gültige URL.");
    await expect(
      setServiceKey(
        db,
        "TRACCAR_URL",
        "https://a:b@traccar.example.org",
        "chef",
      ),
    ).rejects.toThrow("TRACCAR_URL ist nur die Basis-URL");
    await setServiceKey(
      db,
      "TRACCAR_URL",
      "https://traccar.example.org",
      "chef",
    );
    expect(serviceKey("TRACCAR_URL")).toBe("https://traccar.example.org");
  });
});

describe("serviceKey", () => {
  it("prefers the environment over what the admin stored", async () => {
    const db = await freshDb();
    await setServiceKey(db, "W3W_API_KEY", "AUSADMIN", "chef");
    vi.stubEnv("W3W_API_KEY", " AUSUMGEBUNG ");
    expect(serviceKey("W3W_API_KEY")).toBe("AUSUMGEBUNG");
  });

  it("is null without either", () => {
    vi.stubEnv("W3W_API_KEY", "");
    expect(serviceKey("W3W_API_KEY")).toBeNull();
  });
});

describe("loadServiceKeys", () => {
  it("serves what is stored after a restart", async () => {
    vi.stubEnv("TRACCAR_PASSWORD", "");
    const db = await freshDb();
    await setServiceKey(db, "TRACCAR_PASSWORD", "mit Leerzeichen", "chef");
    forgetServiceKeys();
    expect(serviceKey("TRACCAR_PASSWORD")).toBeNull();
    await loadServiceKeys(db);
    expect(serviceKey("TRACCAR_PASSWORD")).toBe("mit Leerzeichen");
  });

  it("skips a key moved to another row, and says which", async () => {
    vi.stubEnv("TRACCAR_TOKEN", "");
    vi.stubEnv("W3W_API_KEY", "");
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const db = await freshDb();
    await setServiceKey(db, "W3W_API_KEY", "GEHEIM12", "chef");
    await db.query(
      `INSERT INTO service_keys (name, sealed, updated_by)
       SELECT 'TRACCAR_TOKEN', sealed, 'x' FROM service_keys
        WHERE name = 'W3W_API_KEY'`,
    );
    forgetServiceKeys();
    await loadServiceKeys(db);
    expect(serviceKey("W3W_API_KEY")).toBe("GEHEIM12");
    expect(serviceKey("TRACCAR_TOKEN")).toBeNull();
    expect(warned).toHaveBeenCalledWith(
      "Schlüssel TRACCAR_TOKEN lässt sich nicht entschlüsseln und bleibt unbeachtet.",
    );
    warned.mockRestore();
  });
});

describe("listServiceKeys", () => {
  it("shows secrets only as set, plain settings in full", async () => {
    vi.stubEnv("W3W_API_KEY", "");
    vi.stubEnv("TRACCAR_URL", "https://env.example.org");
    vi.stubEnv("TRACCAR_TOKEN", "");
    vi.stubEnv("TRACCAR_USER", "");
    vi.stubEnv("TRACCAR_PASSWORD", "");
    const db = await freshDb();
    await setServiceKey(db, "W3W_API_KEY", "GEHEIM12", "chef");
    await setServiceKey(
      db,
      "TRACCAR_TOKEN",
      "abcdefghijklmnopqrstuvwxyz",
      "chef",
    );
    await setServiceKey(db, "TRACCAR_USER", "ortung", "chef");
    const keys = await listServiceKeys(db);
    expect(
      keys.map(({ name, source, shown, updatedBy }) => ({
        name,
        source,
        shown,
        updatedBy,
      })),
    ).toEqual([
      { name: "W3W_API_KEY", source: "admin", shown: null, updatedBy: "chef" },
      {
        name: "TRACCAR_URL",
        source: "umgebung",
        shown: "https://env.example.org",
        updatedBy: null,
      },
      {
        name: "TRACCAR_TOKEN",
        source: "admin",
        shown: "…wxyz",
        updatedBy: "chef",
      },
      {
        name: "TRACCAR_USER",
        source: "admin",
        shown: "ortung",
        updatedBy: "chef",
      },
      { name: "TRACCAR_PASSWORD", source: null, shown: null, updatedBy: null },
    ]);
    expect(JSON.stringify(keys)).not.toContain("GEHEIM12");
    expect(JSON.stringify(keys)).not.toContain("abcdefghijklmnopqrstuv");
  });
});
