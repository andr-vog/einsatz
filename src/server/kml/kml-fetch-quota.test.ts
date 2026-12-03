import { describe, expect, it } from "vitest";
import { ValidationError } from "@/server/validation";
import { type FetchBudget, takeAddress } from "./fetch-budget";
import { KML_QUOTA_EXHAUSTED, KmlFetchQuota } from "./kml-fetch-quota";

/** Ein Laden, das `n` Adressen seines Budgets verbraucht. */
const fetching = (n: number) => async (budget: FetchBudget) => {
  for (let i = 0; i < n; i++) takeAddress(budget);
  return n;
};

const WINDOW = 10 * 60 * 1000;

function quotaAt(start = 0) {
  const clock = { now: start };
  const quota = new KmlFetchQuota(40, WINDOW, () => clock.now);
  return { quota, clock };
}

describe("KmlFetchQuota", () => {
  it("hands each load its own budget and returns the load's result", async () => {
    const { quota } = quotaAt();
    expect(
      await quota.run("anna", async (budget) => budget.addressesLeft),
    ).toBe(20);
  });

  it("refuses a user's load once the addresses of the window are used up", async () => {
    const { quota } = quotaAt();
    await quota.run("anna", fetching(20));
    await quota.run("anna", fetching(20));

    await expect(quota.run("anna", fetching(1))).rejects.toThrow(
      new ValidationError(KML_QUOTA_EXHAUSTED),
    );
  });

  it("counts only what a load fetched, also when it throws", async () => {
    const { quota } = quotaAt();
    await quota.run("anna", fetching(0));
    await expect(
      quota.run("anna", async (budget) => {
        await fetching(20)(budget);
        throw new Error("kaputt");
      }),
    ).rejects.toThrow("kaputt");
    await quota.run("anna", fetching(19));

    await quota.run("anna", fetching(1));
    await expect(quota.run("anna", fetching(0))).rejects.toThrow(
      KML_QUOTA_EXHAUSTED,
    );
  });

  it("keeps users apart", async () => {
    const { quota } = quotaAt();
    await quota.run("anna", fetching(20));
    await quota.run("anna", fetching(20));

    expect(await quota.run("bernd", fetching(5))).toBe(5);
  });

  it("frees the addresses once they leave the window", async () => {
    const { quota, clock } = quotaAt();
    await quota.run("anna", fetching(20));
    clock.now = WINDOW / 2;
    await quota.run("anna", fetching(20));

    clock.now = WINDOW + 1;
    expect(await quota.run("anna", fetching(20))).toBe(20);
    await expect(quota.run("anna", fetching(0))).rejects.toThrow(
      KML_QUOTA_EXHAUSTED,
    );
  });

  it("runs one user's loads one after another, another user's alongside", async () => {
    const { quota } = quotaAt();
    const order: string[] = [];
    const first = Promise.withResolvers<void>();
    const slow = quota.run("anna", async () => {
      order.push("anna 1 start");
      await first.promise;
      order.push("anna 1 end");
    });
    const queued = quota.run("anna", async () => {
      order.push("anna 2");
    });
    await quota.run("bernd", async () => {
      order.push("bernd");
    });
    first.resolve();
    await Promise.all([slow, queued]);

    expect(order).toEqual(["anna 1 start", "bernd", "anna 1 end", "anna 2"]);
  });

  it("forgets users whose window has passed", async () => {
    const { quota, clock } = quotaAt();
    await quota.run("anna", fetching(3));
    await quota.run("bernd", fetching(3));
    clock.now = WINDOW + 1;
    await quota.run("carla", fetching(0));

    expect(quota.trackedUserCount).toBe(0);
  });
});
