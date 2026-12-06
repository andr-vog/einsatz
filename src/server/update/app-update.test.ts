import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  readUpdateState,
  requestUpdate,
  requestUpdateCheck,
  runningVersion,
} from "./app-update";

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);

let dir: string;

const status = (lines: string[]) =>
  writeFileSync(join(dir, "status", "stand"), `${lines.join("\n")}\n`);
const order = () => readFile(join(dir, "auftrag", "auftrag"), "utf8");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "einsatz-update-"));
  mkdirSync(join(dir, "status"));
  mkdirSync(join(dir, "auftrag"));
  vi.stubEnv("EINSATZ_VERSION", A);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe("runningVersion", () => {
  it("is the commit the image was built from, or null", () => {
    expect(runningVersion()).toBe(A);
    vi.stubEnv("EINSATZ_VERSION", "");
    expect(runningVersion()).toBeNull();
    vi.stubEnv("EINSATZ_VERSION", "main");
    expect(runningVersion()).toBeNull();
  });
});

describe("readUpdateState", () => {
  it("says the service is missing without a directory or a status", async () => {
    expect(await readUpdateState(null)).toMatchObject({
      installed: false,
      running: A,
      updateAvailable: false,
    });
    expect(await readUpdateState(dir)).toMatchObject({ installed: false });
  });

  it("reads the status, the new commits and the log", async () => {
    status([
      "geprueft=2026-12-06T09:00:00+01:00",
      `ausgecheckt=${A}`,
      `neueste=${B}`,
      "lauf=fehler",
      "lauf_beginn=2026-12-06T08:00:00+01:00",
      "lauf_ende=2026-12-06T08:05:00+01:00",
      `lauf_ziel=${B}`,
      "lauf_meldung=Bauen fehlgeschlagen = alter Stand läuft",
    ]);
    writeFileSync(
      join(dir, "status", "neu.tsv"),
      `${B}\t2026-12-06T07:00:00+01:00\tLagekarte:\tschneller\nkaputt\n`,
    );
    writeFileSync(join(dir, "status", "protokoll.log"), "==> Sicherung\n");

    expect(await readUpdateState(dir)).toEqual({
      installed: true,
      running: A,
      checkedAt: "2026-12-06T09:00:00+01:00",
      checkedOut: A,
      latest: B,
      newCommits: [
        {
          commit: B,
          date: "2026-12-06T07:00:00+01:00",
          title: "Lagekarte:\tschneller",
        },
      ],
      updateAvailable: true,
      run: {
        state: "fehler",
        startedAt: "2026-12-06T08:00:00+01:00",
        endedAt: "2026-12-06T08:05:00+01:00",
        target: B,
        message: "Bauen fehlgeschlagen = alter Stand läuft",
      },
      pending: false,
      log: "==> Sicherung\n",
    });
  });

  it("offers no update when the running image is the newest", async () => {
    status([`ausgecheckt=${A}`, `neueste=${A}`]);
    expect(await readUpdateState(dir)).toMatchObject({
      updateAvailable: false,
      run: null,
    });
  });

  it("compares with the checked-out commit when the image has no version", async () => {
    vi.stubEnv("EINSATZ_VERSION", "");
    status([`ausgecheckt=${B}`, `neueste=${B}`]);
    expect((await readUpdateState(dir)).updateAvailable).toBe(false);
    status([`ausgecheckt=${A}`, `neueste=${B}`]);
    expect((await readUpdateState(dir)).updateAvailable).toBe(true);
  });

  it("ignores values that are no commit and unknown run states", async () => {
    status(["ausgecheckt=; rm -rf /", "neueste=HEAD", "lauf=vielleicht"]);
    expect(await readUpdateState(dir)).toMatchObject({
      checkedOut: null,
      latest: null,
      updateAvailable: false,
      run: null,
    });
  });

  it("keeps only the end of a long log", async () => {
    status([`neueste=${A}`]);
    writeFileSync(
      join(dir, "status", "protokoll.log"),
      `${"x".repeat(100_000)}Ende`,
    );
    const { log } = await readUpdateState(dir);
    expect(log).toHaveLength(64 * 1024);
    expect(log.endsWith("Ende")).toBe(true);
  });
});

describe("requestUpdateCheck", () => {
  it("leaves an order to check", async () => {
    status([`neueste=${A}`]);
    await requestUpdateCheck(dir);
    expect(await order()).toBe("pruefen\n");
    expect((await readUpdateState(dir)).pending).toBe(true);
  });

  it("leaves a waiting order alone", async () => {
    status([`neueste=${A}`]);
    writeFileSync(join(dir, "auftrag", "auftrag"), `aktualisieren ${B}\n`);
    await requestUpdateCheck(dir);
    expect(await order()).toBe(`aktualisieren ${B}\n`);
  });

  it("refuses without the service", async () => {
    await expect(requestUpdateCheck(null)).rejects.toThrow(
      "Der Update-Dienst ist auf diesem Server nicht eingerichtet.",
    );
    await expect(requestUpdateCheck(dir)).rejects.toThrow(
      "Der Update-Dienst ist auf diesem Server nicht eingerichtet.",
    );
  });
});

describe("requestUpdate", () => {
  beforeEach(() => status([`ausgecheckt=${A}`, `neueste=${B}`, "lauf=ok"]));

  it("orders the update to the newest commit", async () => {
    await requestUpdate(B, dir);
    expect(await order()).toBe(`aktualisieren ${B}\n`);
  });

  it.each([
    ["no commit", "main", "Unbekannte Version."],
    ["no text", { a: 1 }, "Unbekannte Version."],
    ["a command", `${B}\nrm -rf /`, "Unbekannte Version."],
    [
      "another commit",
      C,
      "Diese Version ist nicht mehr die neueste. Bitte neu prüfen.",
    ],
  ])("refuses %s", async (_what, commit, message) => {
    await expect(requestUpdate(commit, dir)).rejects.toThrow(message);
    await expect(order()).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("refuses while an update runs or waits", async () => {
    status([`ausgecheckt=${A}`, `neueste=${B}`, "lauf=laeuft"]);
    await expect(requestUpdate(B, dir)).rejects.toThrow(
      "Ein Update läuft bereits.",
    );
    status([`ausgecheckt=${A}`, `neueste=${B}`, "lauf=ok"]);
    writeFileSync(join(dir, "auftrag", "auftrag"), "pruefen\n");
    await expect(requestUpdate(B, dir)).rejects.toThrow(
      "Ein Update läuft bereits.",
    );
  });

  it("refuses when the app is up to date", async () => {
    vi.stubEnv("EINSATZ_VERSION", B);
    await expect(requestUpdate(B, dir)).rejects.toThrow(
      "Die App ist bereits auf dem neuesten Stand.",
    );
  });

  it("refuses without the service", async () => {
    await expect(requestUpdate(B, null)).rejects.toThrow(
      "Der Update-Dienst ist auf diesem Server nicht eingerichtet.",
    );
  });
});
