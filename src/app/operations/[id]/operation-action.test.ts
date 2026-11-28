import { beforeEach, describe, expect, it, vi } from "vitest";

const requireOperationRight = vi.fn();
const revalidatePath = vi.fn();
const publishOperationChanged = vi.fn();

vi.mock("@/server/auth/current-user", () => ({
  requireOperationRight: (...args: unknown[]) => requireOperationRight(...args),
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => ({ tag: "db" }) }));
vi.mock("next/cache", () => ({
  revalidatePath: (p: string) => revalidatePath(p),
}));
vi.mock("@/server/events/operation-events", () => ({
  publishOperationChanged: (id: string) => publishOperationChanged(id),
}));

import { redirect } from "next/navigation";
import { ValidationError } from "@/server/validation";
import { operationAction } from "./operation-action";

const A_USER = { id: "u1", username: "anna", role: "fuehrung" as const };
const SCOPE = { right: "einsätze-mitarbeiten" as const, operation: "op-1" };

beforeEach(() => {
  vi.restoreAllMocks();
  requireOperationRight.mockReset().mockResolvedValue(A_USER);
  revalidatePath.mockReset();
  publishOperationChanged.mockReset();
});

describe("operationAction", () => {
  it("requires the right in the Einsatz, runs the domain logic, then revalidates the operation", async () => {
    const run = vi.fn(async () => "op-1");
    const result = await operationAction(SCOPE, run);

    expect(result).toEqual({});
    expect(requireOperationRight).toHaveBeenCalledWith(
      "einsätze-mitarbeiten",
      "op-1",
    );
    expect(run).toHaveBeenCalledWith({ tag: "db" }, A_USER);
    expect(revalidatePath).toHaveBeenCalledWith("/operations/op-1");
    expect(publishOperationChanged).toHaveBeenCalledWith("op-1");
  });

  it("maps a business ValidationError to a form error and does not revalidate", async () => {
    const result = await operationAction(SCOPE, async () => {
      throw new ValidationError("Der Text darf nicht leer sein.");
    });
    expect(result).toEqual({ error: "Der Text darf nicht leer sein." });
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(publishOperationChanged).not.toHaveBeenCalled();
  });

  it("rethrows unexpected (non-validation) errors", async () => {
    await expect(
      operationAction(SCOPE, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
  });

  describe("with a fallback message", () => {
    it("logs an unexpected error and returns the fallback without revalidating", async () => {
      const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
      const boom = new Error("boom");

      const result = await operationAction(
        SCOPE,
        async () => {
          throw boom;
        },
        "Das ging schief.",
      );

      expect(result).toEqual({ error: "Das ging schief." });
      expect(errorLog).toHaveBeenCalledWith(expect.anything(), boom);
      expect(revalidatePath).not.toHaveBeenCalled();
      expect(publishOperationChanged).not.toHaveBeenCalled();
    });

    it("still returns a ValidationError's own message and does not log it", async () => {
      const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

      const result = await operationAction(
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
        operationAction(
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

describe("operationAction without the right", () => {
  it("runs nothing when the caller is turned away", async () => {
    requireOperationRight.mockRejectedValue(new Error("NEXT_REDIRECT"));
    const run = vi.fn(async () => "op-1");
    await expect(operationAction(SCOPE, run)).rejects.toThrow("NEXT_REDIRECT");
    expect(run).not.toHaveBeenCalled();
  });
});
