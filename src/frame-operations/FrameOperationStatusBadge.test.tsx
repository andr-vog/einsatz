import { describe, expect, it } from "vitest";
import { render, screen } from "@/test/render";
import { FrameOperationStatusBadge } from "./FrameOperationStatusBadge";

describe("FrameOperationStatusBadge", () => {
  it.each([
    ["planned", false, "in Vorbereitung"],
    ["active", false, "aktiv"],
    ["closed", false, "abgeschlossen"],
    ["closed", true, "nicht durchgeführt"],
  ] as const)(
    "names the status %s (nicht durchgeführt: %s) as „%s“",
    (status, notConducted, label) => {
      render(
        <FrameOperationStatusBadge
          status={status}
          notConducted={notConducted}
        />,
      );
      expect(screen.getByText(label)).toBeInTheDocument();
    },
  );
});
