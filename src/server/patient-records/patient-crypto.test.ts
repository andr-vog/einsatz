import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fileKeyStore, type PatientKeyStore } from "./key-store";
import { openPatientData, sealPatientData } from "./patient-crypto";

let dir: string;
let store: PatientKeyStore;
const CONTEXT = "records.content:00000000-0000-0000-0000-000000000001";

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "einsatz-patient-keys-"));
  vi.stubEnv("AUTH_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  store = fileKeyStore(dir);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe("sealPatientData and openPatientData", () => {
  it("encrypt with the key of the Rahmeneinsatz, differently each time", async () => {
    const op = randomUUID();
    const a = await sealPatientData(store, op, "Max Mustermann", CONTEXT);
    const b = await sealPatientData(store, op, "Max Mustermann", CONTEXT);
    expect(a).toMatch(/^pp1:1:/);
    expect(a).not.toContain("Mustermann");
    expect(a).not.toBe(b);
    expect(await openPatientData(store, op, a, CONTEXT)).toBe("Max Mustermann");
  });

  it("refuses data moved to another Rahmeneinsatz, field or record", async () => {
    const op = randomUUID();
    const sealed = await sealPatientData(store, op, "RR 120/80", CONTEXT);
    await expect(
      openPatientData(store, randomUUID(), sealed, CONTEXT),
    ).rejects.toThrow();
    await expect(
      openPatientData(store, op, sealed, `${CONTEXT}x`),
    ).rejects.toThrow();
  });

  it("refuses changed data", async () => {
    const op = randomUUID();
    const sealed = await sealPatientData(store, op, "RR 120/80", CONTEXT);
    const parts = sealed.split(":");
    const data = Buffer.from(parts[4], "base64");
    data[0] ^= 1;
    parts[4] = data.toString("base64");
    await expect(
      openPatientData(store, op, parts.join(":"), CONTEXT),
    ).rejects.toThrow();
  });

  it("opens older data after a rotation and seals new data with the new key", async () => {
    const op = randomUUID();
    const old = await sealPatientData(store, op, "alt", CONTEXT);
    await store.rotate(op);
    const fresh = await sealPatientData(store, op, "neu", CONTEXT);
    expect(fresh).toMatch(/^pp1:2:/);
    expect(await openPatientData(store, op, old, CONTEXT)).toBe("alt");
    expect(await openPatientData(store, op, fresh, CONTEXT)).toBe("neu");
  });

  it("leaves nothing readable once the key is destroyed", async () => {
    const op = randomUUID();
    const sealed = await sealPatientData(store, op, "Max Mustermann", CONTEXT);
    await store.destroy(op);
    await expect(openPatientData(store, op, sealed, CONTEXT)).rejects.toThrow(
      /vernichtet|fehlt/,
    );
  });

  it("refuses an unknown format", async () => {
    await expect(
      openPatientData(store, randomUUID(), "v2:a:b:c", CONTEXT),
    ).rejects.toThrow(/Format/);
  });
});
