import { beforeEach, describe, expect, it, vi } from "vitest";

const requireFrameOperationRight = vi.fn();
const revalidatePath = vi.fn();
const publishFrameOperationChanged = vi.fn();
const dbState = vi.hoisted(() => ({ db: { tag: "db" } as unknown }));

vi.mock("@/server/auth/current-user", () => ({
  requireFrameOperationRight: (...args: unknown[]) =>
    requireFrameOperationRight(...args),
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => dbState.db }));
vi.mock("next/cache", () => ({
  revalidatePath: (p: string) => revalidatePath(p),
}));
vi.mock("@/server/events/frame-operation-events", () => ({
  publishFrameOperationChanged: (id: string) =>
    publishFrameOperationChanged(id),
}));

import { redirect } from "next/navigation";
import type { Db } from "@/server/db/db";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  frameOperationAction,
  isFrameOperationClosed,
} from "./frame-operation-action";

const A_USER = { id: "u1", username: "anna", role: "fuehrung" as const };
const SCOPE = {
  right: "einsätze-mitarbeiten" as const,
  frameOperation: "op-1",
};

beforeEach(() => {
  vi.restoreAllMocks();
  dbState.db = { tag: "db" };
  requireFrameOperationRight.mockReset().mockResolvedValue(A_USER);
  revalidatePath.mockReset();
  publishFrameOperationChanged.mockReset();
});

describe("frameOperationAction", () => {
  it("requires the right in the Rahmeneinsatz, runs the domain logic, then revalidates the frame operation", async () => {
    const run = vi.fn(async () => "op-1");
    const result = await frameOperationAction(SCOPE, run);

    expect(result).toEqual({});
    expect(requireFrameOperationRight).toHaveBeenCalledWith(
      "einsätze-mitarbeiten",
      "op-1",
      { lateEntry: undefined },
    );
    expect(run).toHaveBeenCalledWith({ tag: "db" }, A_USER);
    expect(revalidatePath).toHaveBeenCalledWith("/rahmeneinsaetze/op-1");
    expect(publishFrameOperationChanged).toHaveBeenCalledWith("op-1");
  });

  it("maps a business ValidationError to a form error and does not revalidate", async () => {
    const result = await frameOperationAction(SCOPE, async () => {
      throw new ValidationError("Der Text darf nicht leer sein.");
    });
    expect(result).toEqual({ error: "Der Text darf nicht leer sein." });
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(publishFrameOperationChanged).not.toHaveBeenCalled();
  });

  it("rethrows unexpected (non-validation) errors", async () => {
    await expect(
      frameOperationAction(SCOPE, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
  });

  describe("with a fallback message", () => {
    it("logs an unexpected error and returns the fallback without revalidating", async () => {
      const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
      const boom = new Error("boom");

      const result = await frameOperationAction(
        SCOPE,
        async () => {
          throw boom;
        },
        "Das ging schief.",
      );

      expect(result).toEqual({ error: "Das ging schief." });
      expect(errorLog).toHaveBeenCalledWith(expect.anything(), boom);
      expect(revalidatePath).not.toHaveBeenCalled();
      expect(publishFrameOperationChanged).not.toHaveBeenCalled();
    });

    it("still returns a ValidationError's own message and does not log it", async () => {
      const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

      const result = await frameOperationAction(
        SCOPE,
        async () => {
          throw new ValidationError("Der Text darf nicht leer sein.");
        },
        "Das ging schief.",
      );

      expect(result).toEqual({ error: "Der Text darf nicht leer sein." });
      expect(errorLog).not.toHaveBeenCalled();
    });

    it("lets a Next navigation error such as redirect through", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});

      await expect(
        frameOperationAction(
          SCOPE,
          async () => {
            redirect("/login");
          },
          "Das ging schief.",
        ),
      ).rejects.toThrow("NEXT_REDIRECT");
    });
  });
});

describe("frameOperationAction without the right", () => {
  it("runs nothing when the caller is turned away", async () => {
    requireFrameOperationRight.mockRejectedValue(new Error("NEXT_REDIRECT"));
    const run = vi.fn(async () => "op-1");
    await expect(frameOperationAction(SCOPE, run)).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(run).not.toHaveBeenCalled();
  });
});

describe("a closed Rahmeneinsatz", () => {
  async function closedOne(): Promise<{ db: Db; id: string }> {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Vorbei" });
    await closeFrameOperation(db, op.id, "chef");
    dbState.db = db;
    return { db, id: op.id };
  }

  it("is refused before the domain logic runs: it is documentation now", async () => {
    const { id } = await closedOne();
    const run = vi.fn(async () => id);

    const result = await frameOperationAction(
      { right: "einsätze-mitarbeiten", frameOperation: id },
      run,
    );

    expect(result).toEqual({ error: "Der Rahmeneinsatz ist abgeschlossen." });
    expect(run).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("is refused also when the Rahmeneinsatz comes from the changed object", async () => {
    const { id } = await closedOne();
    const run = vi.fn(async () => id);

    const result = await frameOperationAction(
      { right: "einsätze-mitarbeiten", frameOperation: async () => id },
      run,
    );

    expect(result).toEqual({ error: "Der Rahmeneinsatz ist abgeschlossen." });
    expect(run).not.toHaveBeenCalled();
  });

  it("is let through for an action that says it handles one (`whenClosed`)", async () => {
    const { id } = await closedOne();
    const run = vi.fn(async () => id);

    const result = await frameOperationAction(
      { right: "einsätze-führen", frameOperation: id, whenClosed: true },
      run,
    );

    expect(result).toEqual({});
    expect(run).toHaveBeenCalled();
  });
});

describe("isFrameOperationClosed", () => {
  it("knows closed from active, and takes an unknown or malformed ID as not closed", async () => {
    const db = await freshDb();
    const active = await createFrameOperation(db, { name: "Läuft" });
    const closed = await createFrameOperation(db, { name: "Vorbei" });
    await closeFrameOperation(db, closed.id);

    expect(await isFrameOperationClosed(db, active.id)).toBe(false);
    expect(await isFrameOperationClosed(db, closed.id)).toBe(true);
    expect(
      await isFrameOperationClosed(db, "00000000-0000-4000-8000-000000000000"),
    ).toBe(false);
    expect(await isFrameOperationClosed(db, "op-1")).toBe(false);
    expect(await isFrameOperationClosed(db, async () => null)).toBe(false);
  });
});
