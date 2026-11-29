import { beforeEach, describe, expect, it, vi } from "vitest";

const requireFrameOperationRight = vi.fn();
const revalidatePath = vi.fn();
const publishFrameOperationChanged = vi.fn();

vi.mock("@/server/auth/current-user", () => ({
  requireFrameOperationRight: (...args: unknown[]) =>
    requireFrameOperationRight(...args),
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => ({ tag: "db" }) }));
vi.mock("next/cache", () => ({
  revalidatePath: (p: string) => revalidatePath(p),
}));
vi.mock("@/server/events/frame-operation-events", () => ({
  publishFrameOperationChanged: (id: string) =>
    publishFrameOperationChanged(id),
}));

import { redirect } from "next/navigation";
import { ValidationError } from "@/server/validation";
import { frameOperationAction } from "./frame-operation-action";

const A_USER = { id: "u1", username: "anna", role: "fuehrung" as const };
const SCOPE = {
  right: "einsätze-mitarbeiten" as const,
  frameOperation: "op-1",
};

beforeEach(() => {
  vi.restoreAllMocks();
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
