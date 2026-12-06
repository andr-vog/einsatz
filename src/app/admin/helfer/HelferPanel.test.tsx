import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/app/action-result";
import { render, screen, waitFor, within } from "@/test/render";
import {
  type HelferItem,
  HelferPanel,
  type HelferPanelProps,
} from "./HelferPanel";

const VICO: HelferItem = {
  id: "h1",
  username: "STMVicoVogelgesang",
  firstName: "Vico",
  lastName: "Vogelgesang",
  displayName: "Vico Vogelgesang (STM)",
  organizationalUnitId: "u1",
  organizationalUnit: "OV Steinheim",
  email: "vico@example.org",
  active: true,
  hasAccess: false,
  invitationUntil: null,
};
const STEFAN: HelferItem = {
  ...VICO,
  id: "h2",
  username: "GROStefanKoch",
  firstName: "Stefan",
  lastName: "Koch",
  displayName: "Stefan Koch (GRO)",
  organizationalUnitId: "u2",
  organizationalUnit: "OV Großbottwar",
  email: null,
  hasAccess: true,
};
const ALT: HelferItem = {
  ...VICO,
  id: "h3",
  username: "STMAnnaAlt",
  displayName: "Anna Alt (STM)",
  active: false,
};
const UNITS = [
  { id: "u1", name: "OV Steinheim", abbreviation: "STM" },
  { id: "u2", name: "OV Großbottwar", abbreviation: "GRO" },
];

function setup(over: Partial<HelferPanelProps> = {}) {
  const props: HelferPanelProps = {
    helfer: [VICO, STEFAN, ALT],
    units: UNITS,
    mailAvailable: true,
    onCreate: vi.fn(async (): Promise<ActionResult> => ({})),
    onImport: vi.fn(async () => ({
      created: ["STMStefanKoch"],
      skipped: ["STMVicoVogelgesang"],
      unreadable: [],
    })),
    onUpdate: vi.fn(async (): Promise<ActionResult> => ({})),
    onSetActive: vi.fn(async (): Promise<ActionResult> => ({})),
    onInvite: vi.fn(async () => ({
      token: "tok-123",
      expiresAt: "2026-12-13T20:00:00.000Z",
    })),
    onMailInvitation: vi.fn(async (): Promise<ActionResult> => ({})),
    ...over,
  };
  render(<HelferPanel {...props} />);
  return props;
}

const row = (name: string) =>
  screen.getByRole("cell", { name }).closest("tr") as HTMLElement;

describe("HelferPanel", () => {
  it("lists the active Helfer with their access", () => {
    setup();
    expect(
      within(row("Vico Vogelgesang (STM)")).getByText("ohne Zugang"),
    ).toBeVisible();
    expect(within(row("Stefan Koch (GRO)")).getByText("Zugang")).toBeVisible();
    expect(screen.queryByText("Anna Alt (STM)")).toBeNull();
  });

  it("offers an invitation only to Helfer without access", () => {
    setup();
    expect(
      within(row("Vico Vogelgesang (STM)")).getByRole("button", {
        name: "Einladen",
      }),
    ).toBeVisible();
    expect(
      within(row("Stefan Koch (GRO)")).queryByRole("button", {
        name: "Einladen",
      }),
    ).toBeNull();
  });

  it("creates a Helfer with name, unit and mail address", async () => {
    const props = setup();
    await userEvent.click(
      screen.getByRole("button", { name: "Helfer anlegen" }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: "Vorname" }),
      "Lea",
    );
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: "Nachname" }),
      "Lang",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Anlegen" }),
    );
    expect(props.onCreate).toHaveBeenCalledWith({
      firstName: "Lea",
      lastName: "Lang",
      organizationalUnitId: "u1",
      email: null,
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("imports a list and says what happened", async () => {
    const props = setup();
    await userEvent.click(
      screen.getByRole("button", { name: "Liste einfügen" }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: /Namen/ }),
      "Koch, Stefan",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Anlegen" }),
    );
    expect(props.onImport).toHaveBeenCalledWith({
      organizationalUnitId: "u1",
      text: "Koch, Stefan",
    });
    expect(
      await within(dialog).findByText("1 angelegt: STMStefanKoch"),
    ).toBeVisible();
    expect(
      within(dialog).getByText("Schon vorhanden: STMVicoVogelgesang"),
    ).toBeVisible();
  });

  it("shows the invitation as link and QR code", async () => {
    const props = setup();
    await userEvent.click(
      within(row("Vico Vogelgesang (STM)")).getByRole("button", {
        name: "Einladen",
      }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Link und QR-Code zeigen" }),
    );
    expect(props.onInvite).toHaveBeenCalledWith("h1");
    expect(
      await within(dialog).findByRole("img", { name: "QR-Code Einladung" }),
    ).toBeVisible();
    expect(within(dialog).getByText(/\/einladung\/tok-123$/)).toBeVisible();
  });

  it("mails the invitation when mail is set up and an address is known", async () => {
    const props = setup();
    await userEvent.click(
      within(row("Vico Vogelgesang (STM)")).getByRole("button", {
        name: "Einladen",
      }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Per E-Mail schicken" }),
    );
    expect(props.onMailInvitation).toHaveBeenCalledWith("h1");
    expect(
      await within(dialog).findByText(
        "Einladung an vico@example.org verschickt.",
      ),
    ).toBeVisible();
  });

  it("offers no mail without a mail setup", async () => {
    setup({ mailAvailable: false });
    await userEvent.click(
      within(row("Vico Vogelgesang (STM)")).getByRole("button", {
        name: "Einladen",
      }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).queryByRole("button", { name: "Per E-Mail schicken" }),
    ).toBeNull();
  });

  it("deactivates a Helfer", async () => {
    const props = setup();
    await userEvent.click(
      within(row("Stefan Koch (GRO)")).getByRole("button", {
        name: "Deaktivieren",
      }),
    );
    expect(props.onSetActive).toHaveBeenCalledWith("h2", false);
  });

  it("asks for a Kürzel first when no unit has one", () => {
    setup({ units: [] });
    expect(
      screen.getByRole("button", { name: "Helfer anlegen" }),
    ).toBeDisabled();
    expect(screen.getByText(/zuerst in den Stammdaten/)).toBeVisible();
  });
});
