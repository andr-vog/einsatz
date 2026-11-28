import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/app/action-result";
import { act, render, screen, waitFor } from "@/test/render";
import {
  TraccarDevicePanel,
  type TraccarDevicePanelProps,
} from "./TraccarDevicePanel";

const GPS_RTW = {
  id: 7,
  name: "GPS RTW",
  status: "online",
  lastUpdate: "2026-07-01T10:00:00Z",
};
const GPS_KTW = { id: 8, name: "GPS KTW", status: "unknown", lastUpdate: null };

async function setup(over: Partial<TraccarDevicePanelProps> = {}) {
  const props: TraccarDevicePanelProps = {
    deviceId: null,
    positionSource: "manual",
    reportedAt: null,
    onLoadDevices: vi.fn(async () => ({ devices: [GPS_RTW, GPS_KTW] })),
    onAssign: vi.fn(async (): Promise<ActionResult> => ({})),
    onUnassign: vi.fn(async (): Promise<ActionResult> => ({})),
    ...over,
  };
  render(<TraccarDevicePanel {...props} />);
  // Die Geräte laden beim Öffnen; erst danach ist das Panel ruhig.
  await act(async () => {});
  return props;
}

const deviceSelect = () =>
  screen.getByRole("combobox", { name: "Traccar-Gerät" });

async function openDevices() {
  await userEvent.click(deviceSelect());
  return screen.findAllByRole("option");
}

describe("TraccarDevicePanel", () => {
  it("lists the Traccar devices with ID and last contact", async () => {
    await setup();
    const options = await openDevices();
    expect(options.map((o) => o.textContent)).toEqual([
      "GPS RTW (ID 7) · letzter Kontakt 01.07.26, 12:00",
      "GPS KTW (ID 8) · noch kein Kontakt",
    ]);
  });

  it("assigns the chosen device", async () => {
    const props = await setup();
    await openDevices();
    await userEvent.click(screen.getByRole("option", { name: /GPS KTW/ }));
    expect(props.onAssign).toHaveBeenCalledWith(8);
  });

  it("shows the assigned device, its last fix and lets it go", async () => {
    const props = await setup({
      deviceId: 7,
      positionSource: "traccar",
      reportedAt: new Date("2026-07-01T10:05:00Z"),
    });
    await waitFor(() =>
      expect(deviceSelect()).toHaveValue(
        "GPS RTW (ID 7) · letzter Kontakt 01.07.26, 12:00",
      ),
    );
    expect(
      screen.getByText(
        "Positionsquelle: Live (Traccar) – zuletzt gemeldet: 01.07.26, 12:05",
      ),
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", { name: "Zuordnung lösen" }),
    );
    expect(props.onUnassign).toHaveBeenCalled();
  });

  it("says when an assigned device has not reported yet", async () => {
    await setup({ deviceId: 7 });
    expect(
      screen.getByText("Noch keine Position von Traccar."),
    ).toBeInTheDocument();
  });

  it("keeps an assigned device that Traccar no longer lists", async () => {
    await setup({
      deviceId: 9,
      onLoadDevices: async () => ({ devices: [GPS_RTW] }),
    });
    await waitFor(() =>
      expect(deviceSelect()).toHaveValue("ID 9 (in Traccar nicht gefunden)"),
    );
  });

  it("shows why the devices could not be loaded", async () => {
    await setup({
      onLoadDevices: async () => ({ error: "Traccar ist nicht erreichbar." }),
    });
    expect(
      await screen.findByText("Traccar ist nicht erreichbar."),
    ).toBeInTheDocument();
  });

  it("shows why an assignment failed", async () => {
    await setup({
      onAssign: async () => ({
        error:
          "Das Traccar-Gerät ist schon dem Kartenzeichen „RTW 2“ zugeordnet.",
      }),
    });
    await openDevices();
    await userEvent.click(screen.getByRole("option", { name: /GPS RTW/ }));
    expect(
      await screen.findByText(
        "Das Traccar-Gerät ist schon dem Kartenzeichen „RTW 2“ zugeordnet.",
      ),
    ).toBeInTheDocument();
  });
});
