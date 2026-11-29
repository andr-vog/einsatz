import { describe, expect, it } from "vitest";
import { render, screen, within } from "@/test/render";
import { FrameOperationLogPanel } from "./FrameOperationLogPanel";

describe("FrameOperationLogPanel", () => {
  it("says so when nothing has been recorded yet", () => {
    render(<FrameOperationLogPanel entries={[]} />);
    expect(screen.getByText(/noch keine einträge/i)).toBeInTheDocument();
  });

  it("lists each entry with Berlin time, text and actor, oldest first", () => {
    render(
      <FrameOperationLogPanel
        entries={[
          {
            id: "1",
            occurredAt: "2026-07-01T08:15:30Z",
            actor: "anna",
            text: "Traccar-Gerät zugeordnet",
          },
          {
            id: "2",
            occurredAt: "2026-07-01T09:00:05Z",
            actor: null,
            text: "Traccar-Gerät gelöst",
          },
        ]}
      />,
    );
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("01.07.26, 10:15:30")).toBeVisible();
    expect(within(rows[0]).getByText("Traccar-Gerät zugeordnet")).toBeVisible();
    expect(within(rows[0]).getByText("anna")).toBeVisible();
    expect(within(rows[1]).getByText("Traccar-Gerät gelöst")).toBeVisible();
    expect(within(rows[1]).getByText("–")).toBeVisible();
  });

  it("offers nothing to change or delete", () => {
    render(
      <FrameOperationLogPanel
        entries={[
          {
            id: "1",
            occurredAt: "2026-07-01T08:15:30Z",
            actor: "anna",
            text: "Traccar-Gerät zugeordnet",
          },
        ]}
      />,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
