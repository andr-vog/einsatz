import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@/test/render";
import { MemberPanel, type MemberPanelProps } from "./MemberPanel";

function setup(over: Partial<MemberPanelProps> = {}) {
  const props: MemberPanelProps = {
    members: [{ id: "u1", username: "carla" }],
    assignable: [
      { id: "u1", username: "carla" },
      { id: "u2", username: "dora" },
    ],
    onAssign: vi.fn(async () => ({})),
    onUnassign: vi.fn(async () => ({})),
    ...over,
  };
  render(<MemberPanel {...props} />);
  return props;
}

describe("MemberPanel", () => {
  it("lists the assigned Mitarbeit and takes a Zuweisung back", async () => {
    const props = setup();
    expect(
      within(screen.getByTestId("members")).getByText("carla"),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Zuweisung von carla entziehen" }),
    );
    expect(props.onUnassign).toHaveBeenCalledWith("u1");
  });

  it("offers only those not yet assigned, and assigns the chosen one", async () => {
    const props = setup();
    await userEvent.click(
      screen.getByRole("combobox", { name: "Mitarbeit zuweisen" }),
    );
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "dora",
    ]);
    await userEvent.click(screen.getByRole("option", { name: "dora" }));
    await userEvent.click(screen.getByRole("button", { name: "Zuweisen" }));
    expect(props.onAssign).toHaveBeenCalledWith("u2");
  });

  it("says when nobody is assigned yet", () => {
    setup({ members: [] });
    expect(screen.getByText("Noch niemand zugewiesen.")).toBeInTheDocument();
  });

  it("shows the error an action returns", async () => {
    setup({
      onUnassign: async () => ({
        error: "Der Rahmeneinsatz ist abgeschlossen.",
      }),
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Zuweisung von carla entziehen" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Der Rahmeneinsatz ist abgeschlossen.",
      ),
    );
  });

  it("only lists the Zuweisungen of a closed Rahmeneinsatz", () => {
    setup({ readOnly: true });
    expect(screen.getByText("carla")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(
      screen.getByText(
        "Der Rahmeneinsatz ist abgeschlossen; die Zuweisungen lassen sich nicht mehr ändern.",
      ),
    ).toBeInTheDocument();
  });
});
