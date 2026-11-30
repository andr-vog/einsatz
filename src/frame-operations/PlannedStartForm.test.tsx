import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@/test/render";
import { PlannedStartForm } from "./PlannedStartForm";

describe("PlannedStartForm", () => {
  it("starts with the current geplanter Beginn and saves a new one", async () => {
    const onSave = vi.fn(async () => ({}));
    const onSaved = vi.fn();
    render(
      <PlannedStartForm
        plannedStart="2026-12-05T07:00:00.000Z"
        onSave={onSave}
        onSaved={onSaved}
      />,
    );
    const field = screen.getByLabelText("Geplanter Beginn");
    expect(field).toHaveValue("2026-12-05T08:00");

    fireEvent.change(field, { target: { value: "2026-12-05T09:30" } });
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));

    expect(onSave).toHaveBeenCalledWith("2026-12-05T09:30");
    expect(onSaved).toHaveBeenCalled();
  });

  it("clears the geplanter Beginn", async () => {
    const onSave = vi.fn(async () => ({}));
    render(
      <PlannedStartForm
        plannedStart="2026-12-05T07:00:00.000Z"
        onSave={onSave}
        onSaved={() => {}}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Leeren" }));
    expect(screen.getByLabelText("Geplanter Beginn")).toHaveValue("");
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
    expect(onSave).toHaveBeenCalledWith("");
  });

  it("shows a refused change and stays open", async () => {
    const onSaved = vi.fn();
    render(
      <PlannedStartForm
        plannedStart={null}
        onSave={async () => ({
          error:
            "Der geplante Beginn lässt sich nur in der Vorbereitung ändern.",
        })}
        onSaved={onSaved}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
    expect(
      await screen.findByText(
        "Der geplante Beginn lässt sich nur in der Vorbereitung ändern.",
      ),
    ).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
  });
});
