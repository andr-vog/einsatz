import { describe, expect, it } from "vitest";
import {
  enterLageansicht,
  LOST_WITHIN_MS,
  recentlyLost,
} from "./frame-operation-presence";

const op = () => `op-${Math.random()}`;

describe("presence in a Lageansicht", () => {
  it("names who lost the live connection lately and has not come back", () => {
    const id = op();
    const leave = enterLageansicht(id, "anna", 1_000);
    enterLageansicht(id, "bernd", 1_000);

    leave(2_000);

    expect(recentlyLost(id, 3_000)).toEqual([
      { name: "anna", lostAt: new Date(2_000) },
    ]);
  });

  it("forgets someone who came back, and counts every open window", () => {
    const id = op();
    const first = enterLageansicht(id, "anna", 0);
    const second = enterLageansicht(id, "anna", 0);
    first(1_000);
    expect(recentlyLost(id, 2_000)).toEqual([]);

    second(3_000);
    enterLageansicht(id, "anna", 4_000);

    expect(recentlyLost(id, 5_000)).toEqual([]);
  });

  it("forgets a loss after a while", () => {
    const id = op();
    enterLageansicht(id, "anna", 0)(1_000);

    expect(recentlyLost(id, 1_000 + LOST_WITHIN_MS + 1)).toEqual([]);
  });

  it("leaves only once, however often the release runs", () => {
    const id = op();
    const leave = enterLageansicht(id, "anna", 0);
    enterLageansicht(id, "anna", 0);

    leave(1_000);
    leave(1_000);

    expect(recentlyLost(id, 2_000)).toEqual([]);
  });
});
