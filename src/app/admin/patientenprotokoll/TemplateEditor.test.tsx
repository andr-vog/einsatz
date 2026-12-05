import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { TemplateContent } from "@/patient-records/template";
import { render, screen, within } from "@/test/render";
import { TemplateEditor, type TemplateEditorProps } from "./TemplateEditor";

const draft: TemplateContent = {
  sections: [
    {
      id: "personalien",
      title: "Personalien",
      items: [
        {
          kind: "field",
          key: "personalien.vorname",
          label: "Vorname",
          required: false,
          extraChoices: [],
        },
        {
          kind: "field",
          key: "uebergabe.transportziel",
          label: "Transportziel",
          required: false,
          extraChoices: [],
        },
      ],
    },
    {
      id: "abcde",
      title: "ABCDE",
      items: [{ kind: "block", key: "xabcde", label: "xABCDE" }],
    },
  ],
};

function setup(props: Partial<TemplateEditorProps> = {}) {
  const onSave = vi.fn(async (_: TemplateContent) => ({}));
  const onPublish = vi.fn(async () => ({}));
  const onDiscard = vi.fn(async () => ({}));
  render(
    <TemplateEditor
      draft={draft}
      draftChanged={false}
      versions={[
        {
          version: 1,
          publishedAt: new Date("2026-12-05T10:00:00Z"),
          publishedBy: "System",
        },
      ]}
      onSave={onSave}
      onPublish={onPublish}
      onDiscard={onDiscard}
      {...props}
    />,
  );
  return { onSave, onPublish, onDiscard };
}

const savedDraft = (onSave: ReturnType<typeof setup>["onSave"]) =>
  onSave.mock.calls.at(-1)?.[0] as TemplateContent;

describe("TemplateEditor", () => {
  it("shows the published Fassung and saves nothing until something changes", () => {
    setup();
    expect(
      screen.getByText(/Veröffentlicht: Fassung 1 vom 05\.12\.26, 11:00/),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Entwurf speichern" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Veröffentlichen" }),
    ).toBeDisabled();
  });

  it("renames a field, marks it required and saves the draft", async () => {
    const { onSave } = setup();
    const input = screen.getByRole("textbox", {
      name: "Beschriftung von „Vorname“",
    });
    await userEvent.clear(input);
    await userEvent.type(input, "Rufname");
    await userEvent.click(
      screen.getAllByRole("checkbox", { name: "Pflicht" })[0],
    );
    expect(screen.getByText("Ungespeicherte Änderungen.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Veröffentlichen" }),
    ).toBeDisabled();
    await userEvent.click(
      screen.getByRole("button", { name: "Entwurf speichern" }),
    );
    expect(savedDraft(onSave).sections[0].items[0]).toEqual({
      kind: "field",
      key: "personalien.vorname",
      label: "Rufname",
      required: true,
      extraChoices: [],
    });
    expect(
      screen.getByRole("button", { name: "Entwurf speichern" }),
    ).toBeDisabled();
  });

  it("moves a field into the next section", async () => {
    const { onSave } = setup();
    await userEvent.click(
      screen.getByRole("button", { name: "„Transportziel“ nach unten" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Entwurf speichern" }),
    );
    expect(
      savedDraft(onSave).sections.map((s) =>
        s.items.map((i) => (i.kind === "custom" ? i.id : i.key)),
      ),
    ).toEqual([["personalien.vorname"], ["uebergabe.transportziel", "xabcde"]]);
  });

  it("adds a custom field like „Läufernummer“", async () => {
    const { onSave } = setup();
    await userEvent.click(
      screen.getAllByRole("button", { name: "Eigenes Feld" })[0],
    );
    const input = screen.getByRole("textbox", {
      name: "Beschriftung von „Neues Feld“",
    });
    await userEvent.clear(input);
    await userEvent.type(input, "Läufernummer");
    await userEvent.click(
      screen.getByRole("button", { name: "Entwurf speichern" }),
    );
    expect(savedDraft(onSave).sections[0].items[2]).toMatchObject({
      kind: "custom",
      type: "text",
      label: "Läufernummer",
    });
  });

  it("offers extra choices for an open choice field and explains a block", () => {
    setup();
    expect(screen.getByText(/Häufige Ziele \(Krankenhäuser\)/)).toBeVisible();
    expect(screen.getAllByLabelText("Weitere Auswahlwerte")[0]).toBeVisible();
    expect(screen.getByText(/Beurteilung nach xABCDE/)).toBeVisible();
    expect(screen.getAllByRole("checkbox", { name: "Pflicht" })).toHaveLength(
      2,
    );
  });

  it("adds and removes a section", async () => {
    const { onSave } = setup();
    await userEvent.click(
      screen.getByRole("button", { name: "Abschnitt hinzufügen" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Abschnitt „Personalien“ entfernen" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Entwurf speichern" }),
    );
    expect(savedDraft(onSave).sections.map((s) => s.title)).toEqual([
      "ABCDE",
      "Neuer Abschnitt",
    ]);
  });

  it("publishes a saved draft and shows why it fails", async () => {
    const onPublish = vi.fn(async () => ({ error: "Geht nicht." }));
    setup({ draftChanged: true, onPublish });
    expect(screen.getByText(/noch nicht veröffentlicht/)).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: "Veröffentlichen" }),
    );
    expect(onPublish).toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent("Geht nicht.");
  });

  it("discards the draft after asking", async () => {
    const { onDiscard } = setup({ draftChanged: true });
    await userEvent.click(
      screen.getByRole("button", { name: "Entwurf verwerfen" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Entwurf verwerfen",
    });
    expect(dialog).toHaveTextContent(
      "Alle Änderungen seit Fassung 1 gehen verloren.",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Verwerfen" }),
    );
    expect(onDiscard).toHaveBeenCalled();
  });

  it("lists every Fassung", () => {
    setup({
      versions: [
        {
          version: 2,
          publishedAt: new Date("2026-12-05T12:00:00Z"),
          publishedBy: "chef",
        },
        {
          version: 1,
          publishedAt: new Date("2026-12-05T10:00:00Z"),
          publishedBy: "System",
        },
      ],
    });
    expect(
      screen.getByText("Fassung 2 · 05.12.26, 13:00 · chef"),
    ).toBeVisible();
    expect(
      screen.getByText("Fassung 1 · 05.12.26, 11:00 · System"),
    ).toBeVisible();
  });
});
