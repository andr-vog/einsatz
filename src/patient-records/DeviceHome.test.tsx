import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/render";
import { DeviceHome, type DeviceHomeProps } from "./DeviceHome";

const ALARM = { id: "e3", label: "E 3 RD 1", address: "Hauptstraße 3" };

function renderHome(overrides: Partial<DeviceHomeProps> = {}) {
  const props: DeviceHomeProps = {
    kind: "helfer",
    records: [],
    incidents: [ALARM],
    vehicleCallSign: "RTW 1/83-1",
    kinds: ["einfaches-ereignis", "patientenprotokoll"],
    onCreate: vi.fn(async () => ({ number: 1 })),
    onSignOut: vi.fn(async () => ({})),
    ...overrides,
  };
  render(<DeviceHome {...props} />);
  return props;
}

describe("DeviceHome", () => {
  it("records a patient for the incident the vehicle is alarmed to", async () => {
    const props = renderHome();
    expect(screen.getByText("RTW 1/83-1")).toBeInTheDocument();
    expect(screen.getByText("E 3 RD 1")).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", { name: "Patient zu Einsatz erfassen" }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Patientenprotokoll" }),
    );

    await waitFor(() =>
      expect(props.onCreate).toHaveBeenCalledWith(
        "patientenprotokoll",
        "e3",
        false,
      ),
    );
  });

  it("records a patient without incident with the big button while the vehicle is not alarmed", async () => {
    const props = renderHome({ incidents: [] });
    expect(
      screen.queryByRole("button", { name: "Patient zu Einsatz erfassen" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Patient ohne Einsatz erfassen" }),
    ).toBeNull();
    expect(
      screen.getByText(/ist gerade keinem Einsatz zugewiesen/),
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", { name: "Patient erfassen" }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Einfaches Ereignis" }),
    );

    await waitFor(() =>
      expect(props.onCreate).toHaveBeenCalledWith(
        "einfaches-ereignis",
        null,
        false,
      ),
    );
  });

  it("offers a helper without vehicle only a patient without incident", async () => {
    renderHome({ vehicleCallSign: null, incidents: [] });
    expect(
      screen.queryByRole("button", { name: "Patient zu Einsatz erfassen" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Patient erfassen" }),
    ).toBeEnabled();
  });

  it("keeps the kinds and the incident choice on a UHS-Gerät", () => {
    renderHome({ kind: "uhs", vehicleCallSign: null });
    expect(
      screen.getByRole("button", { name: "Patientenprotokoll" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Einsatz")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Patient ohne Einsatz erfassen" }),
    ).toBeNull();
  });
});
