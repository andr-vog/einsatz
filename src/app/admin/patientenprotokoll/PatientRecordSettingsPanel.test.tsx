import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import {
  PatientRecordSettingsPanel,
  type PatientRecordSettingsPanelProps,
} from "./PatientRecordSettingsPanel";

const text = (body: string) => ({
  version: 1,
  body,
  createdAt: new Date("2026-12-05T10:00:00Z"),
  createdBy: "System",
});

function setup(props: Partial<PatientRecordSettingsPanelProps> = {}) {
  const handlers = {
    onSetOrganization: vi.fn(async (_: string) => ({})),
    onSaveText: vi.fn(async (_kind: string, _body: string) => ({})),
    onSetStatistics: vi.fn(async (_: unknown) => ({})),
  };
  render(
    <PatientRecordSettingsPanel
      organization="DRK KV Ludwigsburg"
      statistics={{ einsatzart: ["Beratung"], einsatzkriterien: ["Alkohol"] }}
      texts={{
        verweigerung: text("Verweigert."),
        einwilligung: text("Einverstanden."),
        aufklaerung: text("Aufgeklärt."),
      }}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

describe("PatientRecordSettingsPanel", () => {
  it("saves a new Organisation", async () => {
    const { onSetOrganization } = setup();
    const save = screen.getByRole("button", { name: "Organisation speichern" });
    expect(save).toBeDisabled();
    const input = screen.getByRole("textbox", {
      name: "Name der Organisation",
    });
    await userEvent.clear(input);
    await userEvent.type(input, "DRK OV Steinheim");
    await userEvent.click(save);
    expect(onSetOrganization).toHaveBeenCalledWith("DRK OV Steinheim");
  });

  it("saves a declaration text as a new Fassung and shows the current one", async () => {
    const { onSaveText } = setup();
    expect(
      screen.getAllByText("Fassung 1 vom 05.12.26, 11:00 (System)"),
    ).toHaveLength(3);
    const area = screen.getByRole("textbox", { name: "Patientenaufklärung" });
    await userEvent.type(area, " Bitte 112 wählen.");
    await userEvent.click(
      screen.getByRole("button", {
        name: "Patientenaufklärung als neue Fassung speichern",
      }),
    );
    expect(onSaveText).toHaveBeenCalledWith(
      "aufklaerung",
      "Aufgeklärt. Bitte 112 wählen.",
    );
  });

  it("saves the Statistik values", async () => {
    const { onSetStatistics } = setup();
    const [einsatzart] = screen.getAllByLabelText("Einsatzart");
    await userEvent.type(einsatzart, "Betreuung{Enter}");
    await userEvent.click(
      screen.getByRole("button", { name: "Statistik speichern" }),
    );
    expect(onSetStatistics).toHaveBeenCalledWith({
      einsatzart: ["Beratung", "Betreuung"],
      einsatzkriterien: ["Alkohol"],
    });
  });

  it("shows why saving fails", async () => {
    setup({
      onSetOrganization: async () => ({
        error: "Die Organisation braucht einen Namen.",
      }),
    });
    await userEvent.clear(
      screen.getByRole("textbox", { name: "Name der Organisation" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Organisation speichern" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Die Organisation braucht einen Namen.",
    );
  });
});
