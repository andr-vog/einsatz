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

  it("says without network to take the patient on paper, instead of hanging", async () => {
    renderHome({
      incidents: [],
      onCreate: vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    });

    await userEvent.click(
      screen.getByRole("button", { name: "Patient erfassen" }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Einfaches Ereignis" }),
    );

    expect(
      await screen.findByText(/Das hat nicht geklappt/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Ohne Netz den Patienten auf Papier erfassen/),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Einfaches Ereignis" }),
      ).toBeNull(),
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

  it("takes a patient on a UHS-Gerät with one big button, Einsatz and Nacherfassung chosen first", async () => {
    const props = renderHome({ kind: "uhs", vehicleCallSign: null });
    expect(
      screen.queryByRole("button", { name: "Patientenprotokoll" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Patient ohne Einsatz erfassen" }),
    ).toBeNull();

    await userEvent.selectOptions(screen.getByLabelText("Einsatz"), "e3");
    await userEvent.click(
      screen.getByRole("switch", { name: "Papierprotokoll nacherfassen" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Patient aufnehmen" }),
    );
    expect(await screen.findByText("Welches Protokoll?")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Patientenprotokoll" }),
    );

    await waitFor(() =>
      expect(props.onCreate).toHaveBeenCalledWith(
        "patientenprotokoll",
        "e3",
        true,
      ),
    );
  });

  it("takes a patient right away on a UHS-Gerät offering one kind only", async () => {
    const props = renderHome({
      kind: "uhs",
      vehicleCallSign: null,
      incidents: [],
      kinds: ["patientenprotokoll"],
    });
    expect(screen.queryByLabelText("Einsatz")).toBeNull();

    await userEvent.click(
      screen.getByRole("button", { name: "Patient aufnehmen" }),
    );

    await waitFor(() =>
      expect(props.onCreate).toHaveBeenCalledWith(
        "patientenprotokoll",
        null,
        false,
      ),
    );
    expect(screen.queryByText("Welches Protokoll?")).toBeNull();
  });
});
