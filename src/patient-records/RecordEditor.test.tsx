import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/render";
import { RecordEditor, type RecordEditorProps } from "./RecordEditor";
import type { RecordData } from "./record-data";

const DATA: RecordData = {
  id: "00000000-0000-4000-8000-000000000001",
  number: 7,
  kind: "einfaches-ereignis",
  kindLabel: "Einfaches Ereignis",
  status: "offen",
  closure: null,
  holder: "UHS 1",
  lateEntry: false,
  createdAt: "2026-12-05T09:00:00.000Z",
  createdBy: "UHS 1 · UHS-Gerät 1 · Anna",
  closedAt: null,
  closedBy: null,
  templateVersion: 1,
  content: {
    sections: [
      {
        id: "s1",
        title: "Befund",
        items: [
          {
            kind: "custom",
            id: "eigen-1",
            type: "text",
            label: "Beschwerden",
            required: false,
            choices: [],
          },
          {
            kind: "custom",
            id: "eigen-2",
            type: "choice",
            label: "Zustand",
            required: false,
            choices: ["stabil", "kritisch"],
          },
        ],
      },
    ],
  },
  snapshot: {
    organization: "DRK",
    texts: {},
    statistics: { einsatzart: [], einsatzkriterien: [] },
  },
  incident: null,
  values: { "eigen-1": "Kopf" },
  versions: { "eigen-1": "v1" },
  history: [],
  holders: [
    { holder: "UHS 1", since: "2026-12-05T09:00:00.000Z", until: null },
  ],
  placements: [],
  addenda: [],
  access: { read: true, write: true, addend: false, confidential: true },
  confidentialHidden: false,
};

function renderEditor(overrides: Partial<RecordEditorProps> = {}) {
  const props: RecordEditorProps = {
    data: DATA,
    incidents: [],
    stations: [{ id: "uhs-2", name: "UHS 2" }],
    onSave: vi.fn(async (_id: string, changes: { key: string }[]) => ({
      versions: Object.fromEntries(changes.map((c) => [c.key, "v2"])),
    })),
    onClose: vi.fn(async () => ({})),
    onHandOver: vi.fn(async () => ({})),
    onLinkIncident: vi.fn(async () => ({})),
    ...overrides,
  };
  const view = render(<RecordEditor {...props} />);
  return Object.assign(props, { unmount: view.unmount });
}

describe("RecordEditor", () => {
  it("shows its header below the head", () => {
    renderEditor({ header: <p>An UHS ankündigen</p> });
    expect(screen.getByText("An UHS ankündigen")).toBeInTheDocument();
  });

  it("saves each changed field with the version the device knew, then the new one", async () => {
    const props = renderEditor();
    const field = screen.getByLabelText("Beschwerden");

    await userEvent.type(field, "schmerzen");
    await userEvent.click(screen.getByRole("checkbox", { name: "stabil" }));
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));

    expect(props.onSave).toHaveBeenCalledWith(DATA.id, [
      { key: "eigen-1", value: "Kopfschmerzen", base: "v1" },
      { key: "eigen-2", value: "stabil", base: null },
    ]);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Speichern" })).toBeDisabled(),
    );

    await userEvent.type(field, "!");
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));

    expect(props.onSave).toHaveBeenLastCalledWith(DATA.id, [
      { key: "eigen-1", value: "Kopfschmerzen!", base: "v2" },
    ]);
  });

  it("saves what is still pending when the device leaves the protocol", async () => {
    const props = renderEditor();
    await userEvent.type(screen.getByLabelText("Beschwerden"), "!");
    expect(props.onSave).not.toHaveBeenCalled();

    props.unmount();

    expect(props.onSave).toHaveBeenCalledWith(DATA.id, [
      { key: "eigen-1", value: "Kopf!", base: "v1" },
    ]);
  });

  it("keeps the change and shows the conflict when another device changed the field", async () => {
    renderEditor({
      onSave: async () => ({
        error: "Inzwischen auf einem anderen Gerät geändert: Beschwerden.",
      }),
    });

    await userEvent.type(screen.getByLabelText("Beschwerden"), "x");
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));

    expect(
      await screen.findByText(/Inzwischen auf einem anderen Gerät geändert/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Beschwerden")).toHaveValue("Kopfx");
  });

  it("asks for the call sign when handing over to the Rettungsdienst", async () => {
    const props = renderEditor();

    await userEvent.click(screen.getByRole("button", { name: "Abschließen" }));
    await userEvent.click(
      screen.getByRole("radio", { name: "Übergabe an den Rettungsdienst" }),
    );
    await userEvent.type(screen.getByLabelText("Funkrufname"), "RTW 1/83-1");
    const dialog = screen.getByRole("dialog");
    const buttons = dialog.querySelectorAll("button");
    await userEvent.click(
      [...buttons].find((b) => b.textContent === "Abschließen") as HTMLElement,
    );

    expect(props.onClose).toHaveBeenCalledWith(DATA.id, {
      closure: "rettungsdienst",
      callSign: "RTW 1/83-1",
      destination: "",
    });
  });

  it("offers the handover to a UHS as an end and then asks to close the incident", async () => {
    const onCloseIncident = vi.fn(async () => ({}));
    const props = renderEditor({
      onHandOver: vi.fn(async () => ({
        incidentToClose: { id: "e3", label: "E 3 Läufer gestürzt" },
      })),
      onCloseIncident,
    });

    await userEvent.click(screen.getByRole("button", { name: "Abschließen" }));
    await userEvent.click(
      screen.getByRole("radio", { name: "Übergabe an UHS 2" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Übergeben" }));

    expect(props.onHandOver).toHaveBeenCalledWith(DATA.id, "uhs-2");
    expect(
      await screen.findByText(/E 3 Läufer gestürzt abschließen\?/),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Einsatz abschließen" }),
    );
    expect(onCloseIncident).toHaveBeenCalledWith("e3");
  });

  it("leaves the incident open when asked so", async () => {
    const onCloseIncident = vi.fn(async () => ({}));
    renderEditor({
      onClose: vi.fn(async () => ({
        incidentToClose: { id: "e3", label: "E 3 Läufer gestürzt" },
      })),
      onCloseIncident,
    });

    await userEvent.click(screen.getByRole("button", { name: "Abschließen" }));
    await userEvent.click(
      screen.getByRole("radio", { name: "Ohne Patientenkontakt" }),
    );
    const dialog = screen.getByRole("dialog");
    await userEvent.click(
      [...dialog.querySelectorAll("button")].find(
        (b) => b.textContent === "Abschließen",
      ) as HTMLElement,
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Einsatz bleibt offen" }),
    );

    expect(onCloseIncident).not.toHaveBeenCalled();
  });
});
