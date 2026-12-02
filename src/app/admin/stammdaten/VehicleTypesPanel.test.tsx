import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/app/action-result";
import { render, screen, waitFor, within } from "@/test/render";
import {
  VehicleTypesPanel,
  type VehicleTypesPanelProps,
} from "./VehicleTypesPanel";

const RTW = { id: "t1", name: "RTW", active: true };
const OLD = { id: "t2", name: "GW-San alt", active: false };

function setup(over: Partial<VehicleTypesPanelProps> = {}) {
  const props: VehicleTypesPanelProps = {
    types: [RTW, OLD],
    onCreate: vi.fn(async (): Promise<ActionResult> => ({})),
    onUpdate: vi.fn(async (): Promise<ActionResult> => ({})),
    onSetActive: vi.fn(async (): Promise<ActionResult> => ({})),
    ...over,
  };
  render(<VehicleTypesPanel {...props} />);
  return props;
}

const row = (name: string) =>
  screen.getByRole("cell", { name }).closest("tr") as HTMLElement;

describe("VehicleTypesPanel", () => {
  it("lists the active Fahrzeugarten and the deactivated ones on request", async () => {
    setup();
    expect(row("RTW")).toBeVisible();
    expect(screen.queryByText("GW-San alt")).toBeNull();

    await userEvent.click(
      screen.getByRole("checkbox", { name: "Deaktivierte zeigen" }),
    );

    expect(within(row("GW-San alt")).getByText("deaktiviert")).toBeVisible();
  });

  it("deactivates and reactivates one", async () => {
    const props = setup();
    await userEvent.click(
      within(row("RTW")).getByRole("button", { name: "Deaktivieren" }),
    );
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Deaktivierte zeigen" }),
    );
    await userEvent.click(
      within(row("GW-San alt")).getByRole("button", { name: "Reaktivieren" }),
    );

    expect(props.onSetActive).toHaveBeenNthCalledWith(1, "t1", false);
    expect(props.onSetActive).toHaveBeenNthCalledWith(2, "t2", true);
  });

  it("creates one and closes the dialog", async () => {
    const props = setup();
    await userEvent.click(
      screen.getByRole("button", { name: "Fahrzeugart anlegen" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Fahrzeugart anlegen" });
    await userEvent.type(within(dialog).getByLabelText(/Name/), "RTW-I");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Anlegen" }),
    );

    expect(props.onCreate).toHaveBeenCalledWith({ name: "RTW-I" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("renames one and keeps the dialog open with a refusal", async () => {
    const props = setup({
      onUpdate: vi.fn(async () => ({
        error: "Die Fahrzeugart „KTW“ gibt es schon.",
      })),
    });
    await userEvent.click(
      within(row("RTW")).getByRole("button", { name: "Umbenennen" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Fahrzeugart umbenennen",
    });
    expect(
      within(dialog).getByText(
        "Fahrzeuge dieser Art tragen danach den neuen Namen.",
      ),
    ).toBeVisible();
    const name = within(dialog).getByLabelText(/Name/);
    await userEvent.clear(name);
    await userEvent.type(name, "KTW");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Speichern" }),
    );

    expect(props.onUpdate).toHaveBeenCalledWith("t1", { name: "KTW" });
    expect(
      await within(dialog).findByText("Die Fahrzeugart „KTW“ gibt es schon."),
    ).toBeVisible();
  });
});
