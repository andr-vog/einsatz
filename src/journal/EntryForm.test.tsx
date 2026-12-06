import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@/test/render";
import { EntryForm } from "./EntryForm";
import { type EntryContent, NO_ROUTE } from "./entry-route";

type EntryFormProps = ComponentProps<typeof EntryForm>;

const CORRESPONDENTS = ["UHSt 2", "EAL", "Leitstelle"];
const NEW_ENTRY: EntryContent = { text: "", ...NO_ROUTE, channel: "Funk" };
const ROUTED = { sender: "UHSt 2", recipient: "EAL", channel: "Funk" };

function formProps(over: Partial<EntryFormProps> = {}): EntryFormProps {
  return {
    label: "Neuer Eintrag",
    initial: NEW_ENTRY,
    correspondents: CORRESPONDENTS,
    lastUsed: { sender: {}, recipient: {} },
    submitLabel: "Eintrag hinzufügen",
    onSubmit: vi.fn(async () => true),
    error: null,
    onDismissError: vi.fn(),
    ...over,
  };
}

function setup(over: Partial<EntryFormProps> = {}) {
  const props = formProps(over);
  const { rerender } = render(<EntryForm {...props} />);
  return {
    props,
    rerender: (more: Partial<EntryFormProps>) =>
      rerender(<EntryForm {...props} {...more} />),
  };
}

/** Wie eine Korrektur: der Eintrag vorbelegt. */
const correcting = (initial: Partial<EntryContent> = {}) => ({
  label: "Korrektur",
  initial: { text: "Deich hält", ...ROUTED, ...initial },
  submitLabel: "Speichern",
});

const textField = () =>
  screen.getByRole("textbox", { name: /Eintrag|Korrektur/ });
const submitButton = () =>
  screen.getByRole("button", { name: /Eintrag hinzufügen|Speichern/ });
const channelSelect = () => screen.getByRole("combobox", { name: "Weg" });
const channelField = () => screen.getByRole("textbox", { name: "Weg" });
const row = (label: "Von" | "An") => screen.getByRole("group", { name: label });
const routeField = (label: "Von" | "An") =>
  within(row(label)).getByRole("combobox", { name: label });
const chip = (label: "Von" | "An", name: string) =>
  within(row(label)).getByRole("checkbox", { name });
const swapButton = () =>
  screen.getByRole("button", { name: "Von und An tauschen" });

/** Tippt einen Wert in Von oder An, ohne einen Vorschlag zu übernehmen. */
async function typeRoute(label: "Von" | "An", value: string) {
  await userEvent.clear(routeField(label));
  await userEvent.type(routeField(label), `${value}{Escape}`);
}

const STRG_ENTER = "{Control>}{Enter}{/Control}";

/** Von UHSt 2, An EAL, Weg Telefon und der Text. */
async function fillIn(text = "Deich hält") {
  await typeRoute("Von", "UHSt 2");
  await typeRoute("An", "EAL");
  await userEvent.selectOptions(channelSelect(), "Telefon");
  await userEvent.type(textField(), text);
}

const isBefore = (first: Node, second: Node) =>
  Boolean(
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING,
  );

describe("EntryForm", () => {
  it("offers empty Von and An fields above the text field", () => {
    setup();

    for (const label of ["Von", "An"] as const) {
      expect(routeField(label)).toHaveValue("");
      expect(isBefore(row(label), textField())).toBe(true);
    }
    expect(channelSelect()).toHaveDisplayValue("Funk");
  });

  it("offers the values used last on this device as chips", async () => {
    const { props } = setup({
      lastUsed: { sender: { eal: 1 }, recipient: { leitstelle: 1 } },
    });

    await userEvent.click(chip("Von", "EAL"));
    await userEvent.click(chip("An", "Leitstelle"));
    await userEvent.type(textField(), `Deich hält${STRG_ENTER}`);

    expect(props.onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ sender: "EAL", recipient: "Leitstelle" }),
    );
  });

  it("submits the text with the chosen Von, An and Weg", async () => {
    const { props } = setup();

    await fillIn("benötigen RTW");
    await userEvent.click(submitButton());

    expect(props.onSubmit).toHaveBeenCalledWith({
      text: "benötigen RTW",
      sender: "UHSt 2",
      recipient: "EAL",
      channel: "Telefon",
    });
  });

  it.each([
    ["only Von", ["Von"], "Funk", { sender: "EAL", channel: "Funk" }],
    ["only An", ["An"], "ohne", { recipient: "EAL", channel: null }],
    ["only Weg", [], "Telefon", { channel: "Telefon" }],
    ["none of them", [], "ohne", { channel: null }],
  ] as const)("submits with %s", async (_, labels, channel, route) => {
    const { props } = setup();

    for (const label of labels) await typeRoute(label, "EAL");
    await userEvent.selectOptions(channelSelect(), channel);
    await userEvent.type(textField(), "Deich hält");
    await userEvent.click(submitButton());

    expect(props.onSubmit).toHaveBeenCalledWith({
      text: "Deich hält",
      ...NO_ROUTE,
      ...route,
    });
  });

  it("submits the text without the spaces around it", async () => {
    const { props } = setup();

    await userEvent.type(textField(), "  Deich hält  ");
    await userEvent.click(submitButton());

    expect(props.onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ text: "Deich hält" }),
    );
  });

  it.each([
    ["", "no text"],
    ["   ", "only spaces"],
  ])("submits nothing with %j (%s), keeping Von and An", async (text) => {
    const { props } = setup();

    await typeRoute("Von", "UHSt 2");
    await typeRoute("An", "EAL");
    if (text) await userEvent.type(textField(), text);
    await userEvent.click(submitButton());

    expect(props.onSubmit).not.toHaveBeenCalled();
    expect(routeField("Von")).toHaveValue("UHSt 2");
    expect(routeField("An")).toHaveValue("EAL");
  });

  it("swaps Von and An", async () => {
    const { props } = setup();

    await typeRoute("Von", "UHSt 2");
    await typeRoute("An", "EAL");
    await userEvent.click(swapButton());

    expect(routeField("Von")).toHaveValue("EAL");
    await userEvent.type(textField(), `Verstanden${STRG_ENTER}`);
    expect(props.onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ sender: "EAL", recipient: "UHSt 2" }),
    );
  });

  describe("the preset route", () => {
    it("replaces Von, An and Weg and puts the focus in the text field", () => {
      const { rerender } = setup();

      rerender({
        presetRoute: {
          route: { sender: "EAL", recipient: "UHSt 2", channel: "Telefon" },
          seq: 1,
        },
      });

      expect(routeField("Von")).toHaveValue("EAL");
      expect(routeField("An")).toHaveValue("UHSt 2");
      expect(channelSelect()).toHaveDisplayValue("Telefon");
      expect(textField()).toHaveFocus();
    });

    it("keeps the text being typed", async () => {
      const { rerender } = setup();
      await userEvent.type(textField(), "Verstanden");

      rerender({ presetRoute: { route: ROUTED, seq: 1 } });

      expect(textField()).toHaveValue("Verstanden");
    });

    it("applies again for the same route asked again", async () => {
      const { rerender } = setup();
      rerender({ presetRoute: { route: ROUTED, seq: 1 } });
      await typeRoute("Von", "Leitstelle");
      await userEvent.click(textField());

      rerender({ presetRoute: { route: ROUTED, seq: 2 } });

      expect(routeField("Von")).toHaveValue("UHSt 2");
    });
  });

  describe("once submitted", () => {
    it("empties text, Von and An and keeps the Weg", async () => {
      setup();

      await fillIn();
      await userEvent.click(submitButton());

      expect(textField()).toHaveValue("");
      expect(routeField("Von")).toHaveValue("");
      expect(routeField("An")).toHaveValue("");
      expect(channelSelect()).toHaveDisplayValue("Telefon");
    });

    it("keeps a typed Weg", async () => {
      setup();

      await userEvent.selectOptions(channelSelect(), "Andere …");
      await userEvent.type(channelField(), "Melder");
      await userEvent.type(textField(), "Deich hält");
      await userEvent.click(submitButton());

      expect(channelField()).toHaveValue("Melder");
    });
  });

  describe("when saving fails", () => {
    it("keeps text, Von, An and Weg", async () => {
      setup({ onSubmit: vi.fn(async () => false) });

      await fillIn();
      await userEvent.click(submitButton());

      expect(textField()).toHaveValue("Deich hält");
      expect(routeField("Von")).toHaveValue("UHSt 2");
      expect(routeField("An")).toHaveValue("EAL");
      expect(channelSelect()).toHaveDisplayValue("Telefon");
    });
  });

  describe("on Strg+Enter", () => {
    it.each([
      ["the text field", textField],
      ["the Weg", channelSelect],
    ])("submits text, Von, An and Weg in %s", async (_, field) => {
      const { props } = setup();

      await fillIn();
      await userEvent.type(field(), STRG_ENTER);

      expect(props.onSubmit).toHaveBeenCalledWith({
        text: "Deich hält",
        sender: "UHSt 2",
        recipient: "EAL",
        channel: "Telefon",
      });
    });

    it("submits the free-text Weg being typed", async () => {
      const { props } = setup();

      await userEvent.type(textField(), "Deich hält");
      await userEvent.selectOptions(channelSelect(), "Andere …");
      await userEvent.type(channelField(), `Melder${STRG_ENTER}`);

      expect(props.onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ channel: "Melder" }),
      );
    });

    it.each([
      ["Von", "An", { sender: "Kreis", recipient: "EAL" }],
      ["An", "Von", { sender: "EAL", recipient: "Kreis" }],
    ] as const)(
      "submits the %s being typed with the chosen %s",
      async (typed, chosen, route) => {
        const { props } = setup();

        await typeRoute(chosen, "EAL");
        await userEvent.type(textField(), "Deich hält");
        await userEvent.type(routeField(typed), `Kreis${STRG_ENTER}`);

        expect(props.onSubmit).toHaveBeenCalledWith({
          text: "Deich hält",
          ...route,
          channel: "Funk",
        });
      },
    );

    it("submits the suggestion marked in Von", async () => {
      const { props } = setup();

      await userEvent.type(textField(), "Deich hält");
      await userEvent.type(routeField("Von"), `2{ArrowDown}${STRG_ENTER}`);

      expect(props.onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ sender: "UHSt 2" }),
      );
    });

    it("submits nothing without text", async () => {
      const { props } = setup();

      await userEvent.type(textField(), STRG_ENTER);

      expect(props.onSubmit).not.toHaveBeenCalled();
    });
  });

  describe("prefilled, as a correction", () => {
    it("shows the text and Von, An and Weg", () => {
      setup(correcting({ sender: "Leitstelle", recipient: "UHSt 2" }));

      expect(textField()).toHaveValue("Deich hält");
      expect(routeField("Von")).toHaveValue("Leitstelle");
      expect(routeField("An")).toHaveValue("UHSt 2");
      expect(channelSelect()).toHaveDisplayValue("Funk");
    });

    it("submits a changed Von, An and Weg", async () => {
      const { props } = setup(correcting());

      await userEvent.clear(routeField("Von"));
      await typeRoute("An", "Leitstelle");
      await userEvent.selectOptions(channelSelect(), "Persönlich");
      await userEvent.click(submitButton());

      expect(props.onSubmit).toHaveBeenCalledWith({
        text: "Deich hält",
        sender: null,
        recipient: "Leitstelle",
        channel: "Persönlich",
      });
    });

    it("submits the entry's spelling of Von unchanged", async () => {
      const { props } = setup(correcting({ sender: "UHST 2" }));

      await userEvent.click(submitButton());

      expect(props.onSubmit).toHaveBeenCalledWith({
        text: "Deich hält",
        ...ROUTED,
        sender: "UHST 2",
      });
    });

    it("submits the free-text Weg it was opened with, changed, on Strg+Enter", async () => {
      const { props } = setup(correcting({ channel: "Melder" }));

      await userEvent.type(channelField(), ` 3${STRG_ENTER}`);

      expect(props.onSubmit).toHaveBeenCalledWith({
        text: "Deich hält",
        ...ROUTED,
        channel: "Melder 3",
      });
    });

    it("offers Abbrechen", async () => {
      const onCancel = vi.fn();
      setup({ ...correcting(), onCancel });

      await userEvent.click(screen.getByRole("button", { name: "Abbrechen" }));

      expect(onCancel).toHaveBeenCalled();
    });
  });

  it("offers no Abbrechen without onCancel", () => {
    setup();

    expect(screen.queryByRole("button", { name: "Abbrechen" })).toBeNull();
  });

  describe("the preset Weg", () => {
    it("replaces the Weg it started with, also when it arrives later", () => {
      const { rerender } = setup({ presetChannel: "Telefon" });
      expect(channelSelect()).toHaveDisplayValue("Telefon");

      rerender({ presetChannel: null });

      expect(channelSelect()).toHaveDisplayValue("ohne");
    });

    it("does not replace a Weg chosen before it arrives", async () => {
      const { rerender } = setup();
      await userEvent.selectOptions(channelSelect(), "Persönlich");

      rerender({ presetChannel: "Telefon" });

      expect(channelSelect()).toHaveDisplayValue("Persönlich");
    });
  });

  describe("the error", () => {
    it("shows between the text field and the submit button", () => {
      setup({ error: "Der Rahmeneinsatz ist geschlossen." });

      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent("Der Rahmeneinsatz ist geschlossen.");
      expect(isBefore(textField(), alert)).toBe(true);
      expect(isBefore(alert, submitButton())).toBe(true);
    });

    it("is dismissed on its ×", async () => {
      const { props } = setup({ error: "Der Rahmeneinsatz ist geschlossen." });

      await userEvent.click(
        screen.getByRole("button", { name: "Meldung schließen" }),
      );

      expect(props.onDismissError).toHaveBeenCalled();
    });

    it("shows nothing without one", () => {
      setup();

      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  describe("while saving", () => {
    const savingForever = () => vi.fn(() => new Promise<boolean>(() => {}));

    it("sends a double click only once", async () => {
      const { props } = setup({ onSubmit: savingForever() });
      await userEvent.type(textField(), "Deich hält");

      await userEvent.dblClick(submitButton());

      expect(props.onSubmit).toHaveBeenCalledTimes(1);
    });

    it("sends a repeated Strg+Enter only once", async () => {
      const { props } = setup({ onSubmit: savingForever() });
      await userEvent.type(textField(), "Deich hält");

      await userEvent.keyboard("{Control>}{Enter}{Enter}{/Control}");

      expect(props.onSubmit).toHaveBeenCalledTimes(1);
    });

    it("keeps the text field from taking text the save would wipe", async () => {
      setup({ onSubmit: savingForever() });
      await userEvent.type(textField(), "Deich hält");

      await userEvent.click(submitButton());

      expect(textField()).toHaveAttribute("readonly");
    });
  });
});
