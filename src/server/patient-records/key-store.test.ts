import { randomBytes, randomUUID } from "node:crypto";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkKeyDir, fileKeyStore, patientKeyDir } from "./key-store";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "einsatz-patient-keys-"));
  vi.stubEnv("AUTH_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe("fileKeyStore", () => {
  it("creates one key per Rahmeneinsatz on first use and keeps it", async () => {
    const store = fileKeyStore(dir);
    const a = randomUUID();
    const b = randomUUID();
    const first = await store.current(a);
    expect(first.version).toBe(1);
    expect(first.key).toHaveLength(32);
    expect((await store.current(a)).key).toEqual(first.key);
    expect((await fileKeyStore(dir).current(a)).key).toEqual(first.key);
    expect((await store.current(b)).key).not.toEqual(first.key);
  });

  it("stores the key wrapped with AUTH_ENCRYPTION_KEY, readable only by the owner", async () => {
    const store = fileKeyStore(dir);
    const op = randomUUID();
    const { key } = await store.current(op);
    const file = join(dir, op, "1.key");
    expect(readFileSync(file, "utf8")).not.toContain(key.toString("base64"));
    expect(statSync(file).mode & 0o077).toBe(0);
    expect(statSync(join(dir, op)).mode & 0o077).toBe(0);

    vi.stubEnv("AUTH_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    await expect(fileKeyStore(dir).get(op, 1)).rejects.toThrow();
  });

  it("does not open a key file copied to another Rahmeneinsatz", async () => {
    const store = fileKeyStore(dir);
    const op = randomUUID();
    const other = randomUUID();
    await store.current(op);
    await store.current(other);
    const content = readFileSync(join(dir, op, "1.key"));
    const { writeFileSync } = await import("node:fs");
    writeFileSync(join(dir, other, "1.key"), content);
    await expect(fileKeyStore(dir).get(other, 1)).rejects.toThrow();
  });

  it("gives every caller the same key when several create it at once", async () => {
    const op = randomUUID();
    const keys = await Promise.all(
      Array.from({ length: 5 }, () => fileKeyStore(dir).current(op)),
    );
    for (const { key } of keys) expect(key).toEqual(keys[0].key);
    expect(readdirSync(join(dir, op))).toEqual(["1.key"]);
  });

  it("rotates to a new version and keeps the old ones readable", async () => {
    const store = fileKeyStore(dir);
    const op = randomUUID();
    const old = await store.current(op);
    expect(await store.rotate(op)).toBe(2);
    const next = await store.current(op);
    expect(next.version).toBe(2);
    expect(next.key).not.toEqual(old.key);
    expect(await store.get(op, 1)).toEqual(old.key);
  });

  it("destroys every version of a Rahmeneinsatz for good", async () => {
    const store = fileKeyStore(dir);
    const op = randomUUID();
    const kept = randomUUID();
    await store.current(op);
    await store.rotate(op);
    await store.current(kept);
    await store.destroy(op);
    expect(readdirSync(dir)).toEqual([kept]);
    await expect(store.get(op, 1)).rejects.toThrow(/vernichtet|fehlt/);
    await expect(fileKeyStore(dir).get(op, 2)).rejects.toThrow(
      /vernichtet|fehlt/,
    );
  });

  it("refuses an ID that is not a UUID, so no path leaves the directory", async () => {
    const store = fileKeyStore(dir);
    await expect(store.current("../x")).rejects.toThrow(/ID/);
    await expect(store.destroy("..")).rejects.toThrow(/ID/);
  });
});

describe("checkKeyDir", () => {
  it("opens every key of every Rahmeneinsatz and counts them", async () => {
    const store = fileKeyStore(dir);
    const a = randomUUID();
    await store.current(a);
    await store.rotate(a);
    await store.current(randomUUID());

    expect(await checkKeyDir(dir)).toEqual({
      frameOperations: 2,
      keys: 3,
      problems: [],
    });
  });

  it("names each key it cannot open, such as one sealed with another AUTH_ENCRYPTION_KEY", async () => {
    const store = fileKeyStore(dir);
    const op = randomUUID();
    await store.current(op);
    vi.stubEnv("AUTH_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    const fresh = randomUUID();
    await fileKeyStore(dir).current(fresh);

    const result = await checkKeyDir(dir);
    expect(result.keys).toBe(1);
    expect(result.problems).toEqual([expect.stringContaining(`${op}/1.key`)]);
  });

  it("names what does not belong in the directory and skips unfinished files", async () => {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    const op = randomUUID();
    await fileKeyStore(dir).current(op);
    writeFileSync(join(dir, op, ".2.abc.tmp"), "");
    writeFileSync(join(dir, op, "notiz.txt"), "");
    mkdirSync(join(dir, "fremd"));

    const result = await checkKeyDir(dir);
    expect(result.keys).toBe(1);
    expect(result.problems).toHaveLength(2);
    expect(result.problems).toEqual(
      expect.arrayContaining([
        expect.stringContaining("fremd"),
        expect.stringContaining(`${op}/notiz.txt`),
      ]),
    );
  });

  it("reports a missing directory as a problem, not as zero keys", async () => {
    const result = await checkKeyDir(join(dir, "fehlt"));
    expect(result.keys).toBe(0);
    expect(result.problems).toEqual([expect.stringContaining("fehlt")]);
  });
});

describe("patientKeyDir", () => {
  it("is PATIENT_KEY_DIR, otherwise data/patient-keys", () => {
    vi.stubEnv("PATIENT_KEY_DIR", "/srv/keys");
    expect(patientKeyDir()).toBe("/srv/keys");
    vi.stubEnv("PATIENT_KEY_DIR", "");
    expect(patientKeyDir()).toBe(join(process.cwd(), "data", "patient-keys"));
  });
});
