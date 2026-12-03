import { describe, expect, it, vi } from "vitest";

// Die Test-Einrichtung (`src/test/fast-bcrypt.ts`) ersetzt dieses Modul durch
// eine schnelle Fassung im selben Thread; hier zählt das echte.
vi.unmock("@/server/auth/bcrypt-worker");
const { bcryptCompare, bcryptHash } =
  await vi.importActual<typeof import("./bcrypt-worker")>("./bcrypt-worker");

const costOf = (hash: string) => Number(hash.split("$")[2]);

/** Die längste Pause zwischen zwei Ticks der Event-Loop, während `work` läuft. */
async function longestStall(work: () => Promise<unknown>): Promise<number> {
  let longest = 0;
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
  }, 1);
  try {
    await work();
  } finally {
    clearInterval(timer);
  }
  return longest;
}

describe("bcrypt off the event loop", () => {
  it("hashes with the given cost and verifies the hash", async () => {
    const hash = await bcryptHash("correct horse battery", 4);

    expect(costOf(hash)).toBe(4);
    expect(await bcryptCompare("correct horse battery", hash)).toBe(true);
    expect(await bcryptCompare("wrong horse battery", hash)).toBe(false);
  });

  it("runs several at once, each with its own result", async () => {
    const passwords = ["eins-eins-eins", "zwei-zwei-zwei", "drei-drei-drei"];
    const hashes = await Promise.all(passwords.map((p) => bcryptHash(p, 4)));

    expect(
      await Promise.all(passwords.map((p, i) => bcryptCompare(p, hashes[i]))),
    ).toEqual([true, true, true]);
    expect(await bcryptCompare(passwords[0], hashes[1])).toBe(false);
  });

  it("keeps the event loop free while a costly hash runs", async () => {
    // bcryptjs im Hauptthread rechnet in Stücken von bis zu 100 ms.
    await bcryptHash("aufwärmen", 4);
    expect(
      await longestStall(() => bcryptHash("teuer-teuer-teuer", 11)),
    ).toBeLessThan(75);
  });

  it("rejects what bcrypt rejects", async () => {
    await expect(bcryptCompare("x", 42 as unknown as string)).rejects.toThrow(
      "Illegal arguments",
    );
    expect(await bcryptCompare("x", "kein-hash")).toBe(false);
  });
});
