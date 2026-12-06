import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/app/action-result";
import { render, screen, waitFor, within } from "@/test/render";
import {
  OrganizationalUnitsPanel,
  type OrganizationalUnitsPanelProps,
} from "./OrganizationalUnitsPanel";

const OV = {
  id: "u1",
  name: "OV Musterstadt",
  kind: "ortsverein",
  abbreviation: "STM",
  active: true,
} as const;
const SEG = {
  id: "u2",
  name: "SEG Alt",
  kind: "seg",
  abbreviation: null,
  active: false,
} as const;

function setup(over: Partial<OrganizationalUnitsPanelProps> = {}) {
  const props: OrganizationalUnitsPanelProps = {
    units: [OV, SEG],
    onCreate: vi.fn(async (): Promise<ActionResult> => ({})),
    onUpdate: vi.fn(async (): Promise<ActionResult> => ({})),
    onSetActive: vi.fn(async (): Promise<ActionResult> => ({})),
    ...over,
  };
  render(<OrganizationalUnitsPanel {...props} />);
  return props;
}

const row = (name: string) =>
  screen.getByRole("cell", { name }).closest("tr") as HTMLElement;

describe("OrganizationalUnitsPanel", () => {
  it("lists the active Gliederungen with their kind", () => {
    setup();
    expect(within(row("OV Musterstadt")).getByText("Ortsverein")).toBeVisible();
    expect(within(row("OV Musterstadt")).getByText("STM")).toBeVisible();
    expect(screen.queryByText("SEG Alt")).toBeNull();
  });

  it("shows the deactivated ones on request and reactivates one", async () => {
    const props = setup();
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Deaktivierte zeigen" }),
    );
    expect(within(row("SEG Alt")).getByText("deaktiviert")).toBeVisible();
    await userEvent.click(
      within(row("SEG Alt")).getByRole("button", { name: "Reaktivieren" }),
    );
    expect(props.onSetActive).toHaveBeenCalledWith("u2", true);
  });

  it("deactivates one", async () => {
    const props = setup();
    await userEvent.click(
      within(row("OV Musterstadt")).getByRole("button", {
        name: "Deaktivieren",
      }),
    );
    expect(props.onSetActive).toHaveBeenCalledWith("u1", false);
  });

  it("creates one and closes the dialog", async () => {
    const props = setup();
    await userEvent.click(
      screen.getByRole("button", { name: "Gliederung anlegen" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Gliederung anlegen",
    });
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: "Name" }),
      "Bereitschaft Nord",
    );
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: "Kürzel" }),
      "bn",
    );
    await userEvent.click(
      within(dialog).getByRole("combobox", { name: "Art" }),
    );
    await userEvent.click(
      await screen.findByRole("option", { name: "Bereitschaft" }),
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Anlegen" }),
    );

    expect(props.onCreate).toHaveBeenCalledWith({
      name: "Bereitschaft Nord",
      kind: "bereitschaft",
      abbreviation: "BN",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("edits one, keeping the dialog open with a refusal", async () => {
    const props = setup({
      onUpdate: vi.fn(async () => ({
        error: "Die Gliederung „SEG Alt“ gibt es schon.",
      })),
    });
    await userEvent.click(
      within(row("OV Musterstadt")).getByRole("button", { name: "Bearbeiten" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Gliederung bearbeiten",
    });
    const name = within(dialog).getByRole("textbox", { name: "Name" });
    expect(name).toHaveValue("OV Musterstadt");
    await userEvent.clear(name);
    await userEvent.type(name, "SEG Alt");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Speichern" }),
    );

    expect(props.onUpdate).toHaveBeenCalledWith("u1", {
      name: "SEG Alt",
      kind: "ortsverein",
      abbreviation: "STM",
    });
    expect(
      await within(dialog).findByText(
        "Die Gliederung „SEG Alt“ gibt es schon.",
      ),
    ).toBeVisible();
  });

  it("shows a refused deactivation", async () => {
    setup({
      onSetActive: async () => ({ error: "Gliederung nicht gefunden." }),
    });
    await userEvent.click(
      within(row("OV Musterstadt")).getByRole("button", {
        name: "Deaktivieren",
      }),
    );
    expect(await screen.findByText("Gliederung nicht gefunden.")).toBeVisible();
  });
});
