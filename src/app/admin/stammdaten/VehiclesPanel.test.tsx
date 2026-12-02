import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/app/action-result";
import { render, screen, waitFor, within } from "@/test/render";
import {
  type VehicleItem,
  VehiclesPanel,
  type VehiclesPanelProps,
} from "./VehiclesPanel";

const RTW: VehicleItem = {
  id: "v1",
  callSign: "Rotkreuz Musterstadt 83/1",
  vehicleType: "RTW",
  organizationalUnitId: "u1",
  defaultCrew: { leaders: 0, subLeaders: 1, crew: 1 },
  composition: null,
  traccarDeviceId: 7,
  traccarDeviceName: "GPS RTW",
  active: true,
};
const KTW: VehicleItem = {
  ...RTW,
  id: "v2",
  callSign: "Rotkreuz Musterstadt 85/1",
  vehicleType: "KTW",
  organizationalUnitId: null,
  traccarDeviceId: null,
  traccarDeviceName: null,
  active: false,
};

function setup(over: Partial<VehiclesPanelProps> = {}) {
  const props: VehiclesPanelProps = {
    vehicles: [RTW, KTW],
    units: [{ id: "u1", name: "OV Musterstadt", active: true }],
    vehicleTypes: ["KTW", "RTW"],
    traccarDevices: [{ id: 7, label: "GPS RTW (ID 7)" }],
    onCreate: vi.fn(async (): Promise<ActionResult> => ({})),
    onUpdate: vi.fn(async (): Promise<ActionResult> => ({})),
    onSetActive: vi.fn(async (): Promise<ActionResult> => ({})),
    ...over,
  };
  render(<VehiclesPanel {...props} />);
  return props;
}

const row = (callSign: string) =>
  screen.getByRole("cell", { name: callSign }).closest("tr") as HTMLElement;

describe("VehiclesPanel", () => {
  it("lists the active Fahrzeuge with type, Gliederung, crew and Traccar device", () => {
    setup();
    expect(row("Rotkreuz Musterstadt 83/1")).toHaveTextContent(
      /RTW.*OV Musterstadt.*0\/1\/1\/2.*GPS RTW \(ID 7\)/,
    );
    // Die Besatzung als F/UF/E/G mit unterstrichener Gesamtstärke.
    expect(
      within(row("Rotkreuz Musterstadt 83/1")).getByText("2", {
        selector: "u",
      }),
    ).toBeVisible();
    expect(screen.queryByText("Rotkreuz Musterstadt 85/1")).toBeNull();
  });

  it("shows the deactivated ones on request and reactivates one", async () => {
    const props = setup();
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Deaktivierte zeigen" }),
    );
    const ktw = row("Rotkreuz Musterstadt 85/1");
    expect(within(ktw).getByText("deaktiviert")).toBeVisible();
    await userEvent.click(
      within(ktw).getByRole("button", { name: "Reaktivieren" }),
    );
    expect(props.onSetActive).toHaveBeenCalledWith("v2", true);
  });

  it("deactivates one", async () => {
    const props = setup();
    await userEvent.click(
      within(row("Rotkreuz Musterstadt 83/1")).getByRole("button", {
        name: "Deaktivieren",
      }),
    );
    expect(props.onSetActive).toHaveBeenCalledWith("v1", false);
  });

  it("edits one with its current values and closes after saving", async () => {
    const props = setup();
    await userEvent.click(
      within(row("Rotkreuz Musterstadt 83/1")).getByRole("button", {
        name: "Bearbeiten",
      }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Fahrzeug bearbeiten",
    });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Speichern" }),
    );

    expect(props.onUpdate).toHaveBeenCalledWith("v1", {
      callSign: "Rotkreuz Musterstadt 83/1",
      vehicleType: "RTW",
      organizationalUnitId: "u1",
      defaultCrew: { leaders: 0, subLeaders: 1, crew: 1 },
      composition: null,
      traccarDeviceId: 7,
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("names a linked device Traccar no longer lists by its stored name", async () => {
    setup({ traccarDevices: [] });
    await userEvent.click(
      within(row("Rotkreuz Musterstadt 83/1")).getByRole("button", {
        name: "Bearbeiten",
      }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("combobox", { name: "Traccar-Gerät" }),
    ).toHaveValue("GPS RTW (ID 7)");
  });

  it("creates one", async () => {
    const props = setup();
    await userEvent.click(
      screen.getByRole("button", { name: "Fahrzeug anlegen" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Fahrzeug anlegen",
    });
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: "Funkrufname" }),
      "Rotkreuz 83/2",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Anlegen" }),
    );
    expect(vi.mocked(props.onCreate).mock.calls[0][0]).toMatchObject({
      callSign: "Rotkreuz 83/2",
    });
  });
});
