import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PRUNE_INTERVAL_MS,
  startLoginLogPruning,
  stopLoginLogPruning,
} from "./login-log-pruning";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  stopLoginLogPruning();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("startLoginLogPruning", () => {
  it("prunes at once and then once a day", async () => {
    const prune = vi.fn(async () => 0);
    startLoginLogPruning(prune);
    expect(prune).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(PRUNE_INTERVAL_MS);
    expect(prune).toHaveBeenCalledTimes(2);
  });

  it("runs only one schedule, however often it is started", async () => {
    const prune = vi.fn(async () => 0);
    startLoginLogPruning(prune);
    startLoginLogPruning(prune);
    await vi.advanceTimersByTimeAsync(PRUNE_INTERVAL_MS);
    expect(prune).toHaveBeenCalledTimes(2);
  });

  it("logs a failed run and tries again the next day", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const prune = vi
      .fn<() => Promise<number>>()
      .mockRejectedValueOnce(new Error("weg"))
      .mockResolvedValue(3);
    startLoginLogPruning(prune);
    await vi.advanceTimersByTimeAsync(0);
    expect(error).toHaveBeenCalledWith(
      "Anmeldeeinträge nicht aufgeräumt:",
      expect.any(Error),
    );

    await vi.advanceTimersByTimeAsync(PRUNE_INTERVAL_MS);
    expect(prune).toHaveBeenCalledTimes(2);
  });
});
