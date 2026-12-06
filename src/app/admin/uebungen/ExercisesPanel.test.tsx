import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@/test/render";
import { type ExerciseRow, ExercisesPanel } from "./ExercisesPanel";

const exercise: ExerciseRow = {
  id: "e",
  number: "T-2026-001",
  name: "Übung Hochwasser",
  status: "closed",
  notConducted: false,
  exercise: true,
};
const candidate: ExerciseRow = {
  id: "c",
  number: "2026-001",
  name: "Testeinsatz",
  status: "active",
  notConducted: false,
  exercise: false,
};

const setup = (over: Partial<Parameters<typeof ExercisesPanel>[0]> = {}) => {
  const onDelete = vi.fn(async () => ({}));
  const onMark = vi.fn(async () => ({}));
  render(
    <ExercisesPanel
      exercises={[exercise]}
      candidates={[candidate]}
      mayEdit
      onDelete={onDelete}
      onMark={onMark}
      {...over}
    />,
  );
  return { onDelete, onMark };
};

describe("ExercisesPanel", () => {
  it("deletes an exercise after its number is typed", async () => {
    const { onDelete } = setup();
    await userEvent.click(
      within(screen.getByLabelText("T-2026-001 Übung Hochwasser")).getByRole(
        "button",
        { name: "Löschen" },
      ),
    );
    const dialog = await screen.findByRole("dialog", { name: "Übung löschen" });
    await userEvent.type(
      within(dialog).getByLabelText(/Nummer T-2026-001 eingeben/),
      "T-2026-001",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Endgültig löschen" }),
    );
    expect(onDelete).toHaveBeenCalledWith("e", "T-2026-001");
  });

  it("marks a Rahmeneinsatz from before as an exercise after asking", async () => {
    const { onMark } = setup();
    await userEvent.click(
      screen.getByRole("button", { name: "Als Übung kennzeichnen" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Als Übung kennzeichnen",
    });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Als Übung kennzeichnen" }),
    );
    expect(onMark).toHaveBeenCalledWith("c");
  });

  it("offers nothing to change without a second factor", () => {
    setup({ mayEdit: false });
    expect(screen.getByRole("button", { name: "Löschen" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Als Übung kennzeichnen" }),
    ).toBeDisabled();
    expect(
      screen.getByText(/nur nach Anmeldung mit zweitem Faktor/),
    ).toBeInTheDocument();
  });

  it("says when there are no exercises and hides the candidates when there are none", () => {
    setup({ exercises: [], candidates: [] });
    expect(screen.getByText("Keine Übungen.")).toBeInTheDocument();
    expect(
      screen.queryByText("Nachträglich als Übung kennzeichnen"),
    ).toBeNull();
  });
});
