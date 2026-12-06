import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubMatchMedia } from "@/test/match-media";
import { markStartChosen, startsOnLagefuehrung } from "./start-choice";

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("startsOnLagefuehrung", () => {
  it("sends a PC to the Lageführung once per tab", () => {
    stubMatchMedia(true);

    expect(startsOnLagefuehrung()).toBe(true);
    expect(startsOnLagefuehrung()).toBe(false);
  });

  it("keeps a phone on the Lagekarte", () => {
    stubMatchMedia(false);

    expect(startsOnLagefuehrung()).toBe(false);
  });

  it("keeps a tab on the Lagekarte that has already been elsewhere", () => {
    stubMatchMedia(true);
    markStartChosen();

    expect(startsOnLagefuehrung()).toBe(false);
  });
});
