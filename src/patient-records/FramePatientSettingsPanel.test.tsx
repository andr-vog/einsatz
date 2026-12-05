import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { FramePatientSettingsPanel } from "./FramePatientSettingsPanel";
import type { FramePatientSettings } from "./frame-settings";

function setup(
  settings: FramePatientSettings = { disabledKinds: [], extraFields: [] },
  result: { error?: string } = {},
) {
  const onSave = vi.fn(async (_: FramePatientSettings) => result);
  render(<FramePatientSettingsPanel settings={settings} onSave={onSave} />);
  return onSave;
}

const save = () =>
  userEvent.click(
    screen.getByRole("button", { name: "Einstellungen speichern" }),
  );

describe("FramePatientSettingsPanel", () => {
  it("switches a Protokollart off", async () => {
    const onSave = setup();
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Verzichtserklärung" }),
    );
    await save();
    expect(onSave).toHaveBeenCalledWith({
      disabledKinds: ["verzichtserklaerung"],
      extraFields: [],
    });
    expect(await screen.findByText("Gespeichert.")).toBeInTheDocument();
  });

  it("adds a Läufernummer for the chosen Protokollarten", async () => {
    const onSave = setup();
    await userEvent.click(
      screen.getByRole("button", { name: "Feld ergänzen" }),
    );
    await userEvent.type(
      screen.getByRole("textbox", { name: "Beschriftung von „Neues Feld“" }),
      "Läufernummer",
    );
    await userEvent.click(
      screen.getByRole("checkbox", {
        name: "„Läufernummer“ in Einfaches Ereignis",
      }),
    );
    await userEvent.click(screen.getByRole("checkbox", { name: "Pflicht" }));
    await save();
    expect(onSave).toHaveBeenCalledWith({
      disabledKinds: [],
      extraFields: [
        {
          kind: "custom",
          id: expect.stringMatching(/^eigen-re-[0-9a-f]{8}$/),
          type: "text",
          label: "Läufernummer",
          required: true,
          choices: [],
          kinds: [
            "kleines-protokoll",
            "verzichtserklaerung",
            "patientenprotokoll",
          ],
        },
      ],
    });
  });

  it("removes an extra field", async () => {
    const onSave = setup({
      disabledKinds: [],
      extraFields: [
        {
          kind: "custom",
          id: "eigen-re-1",
          type: "text",
          label: "Startblock",
          required: false,
          choices: [],
          kinds: ["patientenprotokoll"],
        },
      ],
    });
    await userEvent.click(
      screen.getByRole("button", { name: "„Startblock“ entfernen" }),
    );
    await save();
    expect(onSave).toHaveBeenCalledWith({ disabledKinds: [], extraFields: [] });
  });

  it("shows the error of the server", async () => {
    setup(undefined, {
      error: "Mindestens eine Protokollart muss angeboten bleiben.",
    });
    await save();
    expect(
      await screen.findByText(
        "Mindestens eine Protokollart muss angeboten bleiben.",
      ),
    ).toBeInTheDocument();
  });
});
