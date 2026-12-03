import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@/test/render";
import {
  RoomDevicesDialog,
  type RoomDevicesDialogProps,
} from "./RoomDevicesDialog";

function setup(over: Partial<RoomDevicesDialogProps> = {}) {
  const props: RoomDevicesDialogProps = {
    opened: true,
    onClose: vi.fn(),
    roomName: "BR Nord",
    devices: [],
    onCreateCode: vi.fn(async () => ({
      code: "abc123",
      expiresAt: "2026-12-03T09:30:00Z",
    })),
    onSignOutAll: vi.fn(async () => ({})),
    ...over,
  };
  render(<RoomDevicesDialog {...props} />);
  return {
    props,
    dialog: within(screen.getByRole("dialog", { name: "Raumgeräte BR Nord" })),
  };
}

describe("RoomDevicesDialog", () => {
  it("shows a QR code with the sign-in link only on request", async () => {
    const { props, dialog } = setup();
    expect(dialog.getByText("Noch kein Raumgerät angemeldet.")).toBeVisible();
    expect(dialog.queryByRole("img", { name: "QR-Code" })).toBeNull();

    await userEvent.click(
      dialog.getByRole("button", { name: "QR-Code für ein Smartphone" }),
    );

    expect(props.onCreateCode).toHaveBeenCalledTimes(1);
    expect(await dialog.findByRole("img", { name: "QR-Code" })).toBeVisible();
    expect(
      dialog.getByText(`${window.location.origin}/raum/anmelden/abc123`),
    ).toBeVisible();
    expect(
      dialog.getByText("Gilt bis 10:30 Uhr und nur für ein Gerät."),
    ).toBeVisible();
    expect(dialog.getByRole("button", { name: "Neuer QR-Code" })).toBeVisible();
  });

  it("lists the signed-in devices and signs them all out after asking", async () => {
    const { props, dialog } = setup({
      devices: [
        {
          number: 1,
          signedInAt: "2026-12-03T08:12:00Z",
          lastUsedAt: "2026-12-03T09:03:00Z",
        },
      ],
    });
    expect(
      dialog.getByText("Raumgerät 1 · angemeldet 09:12 · zuletzt 10:03"),
    ).toBeVisible();

    await userEvent.click(
      dialog.getByRole("button", { name: "Alle Raumgeräte abmelden" }),
    );
    const confirm = within(
      await screen.findByRole("dialog", { name: "Raumgeräte abmelden?" }),
    );
    await userEvent.click(confirm.getByRole("button", { name: "Abmelden" }));

    expect(props.onSignOutAll).toHaveBeenCalledTimes(1);
  });

  it("offers no sign-out without devices", () => {
    const { dialog } = setup();
    expect(
      dialog.queryByRole("button", { name: "Alle Raumgeräte abmelden" }),
    ).toBeNull();
  });

  it("shows why no code came", async () => {
    const { dialog } = setup({
      onCreateCode: async () => ({ error: "Rahmeneinsatz abgeschlossen." }),
    });
    await userEvent.click(
      dialog.getByRole("button", { name: "QR-Code für ein Smartphone" }),
    );
    expect(
      await dialog.findByText("Rahmeneinsatz abgeschlossen."),
    ).toBeVisible();
  });
});
