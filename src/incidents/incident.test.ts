import { describe, expect, it } from "vitest";
import { incidentLabel, incidentName } from "./incident";

describe("incidentLabel", () => {
  it("is „E 3“ for the map and lists", () => {
    expect(incidentLabel(3)).toBe("E 3");
  });
});

describe("incidentName", () => {
  it("is „Einsatz 3“ for texts and the ETB", () => {
    expect(incidentName(3)).toBe("Einsatz 3");
  });
});
