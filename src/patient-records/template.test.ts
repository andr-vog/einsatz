import { describe, expect, it } from "vitest";
import { renderDeclarationText } from "./template";

describe("renderDeclarationText", () => {
  it("puts the Organisation in place of every placeholder", () => {
    expect(
      renderDeclarationText(
        "{Organisation} hilft. {Organisation} dankt.",
        "DRK",
      ),
    ).toBe("DRK hilft. DRK dankt.");
  });
});
