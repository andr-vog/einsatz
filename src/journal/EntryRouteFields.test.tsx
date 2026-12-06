import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@/test/render";
import { EntryChannelSelect, EntryRouteField } from "./EntryRouteFields";
import type { LastUsed } from "./entry-route";

/** Hält den Weg, wie es der Eingabebereich tut, und zeigt ihn zum Prüfen. */
function ChannelHarness({ initial }: { initial: string | null }) {
  const [channel, setChannel] = useState(initial);
  return (
    <>
      <EntryChannelSelect value={channel} onChange={setChannel} />
      <output>{JSON.stringify(channel)}</output>
    </>
  );
}

const channelSelect = () => screen.getByRole("combobox", { name: "Weg" });
const channelField = () => screen.getByRole("textbox", { name: "Weg" });
const backToChoice = () =>
  screen.getByRole("button", { name: "Zurück zur Auswahl" });
const chosenChannel = () => screen.getByRole("status").textContent;

describe("EntryChannelSelect", () => {
  it("offers Funk, Telefon, Persönlich, Andere … and ohne", () => {
    render(<ChannelHarness initial="Funk" />);

    expect(
      screen.getAllByRole("option").map((option) => option.textContent),
    ).toEqual(["Funk", "Telefon", "Persönlich", "Andere …", "ohne"]);
  });

  it("shows the current Weg", () => {
    render(<ChannelHarness initial="Persönlich" />);

    expect(channelSelect()).toHaveDisplayValue("Persönlich");
  });

  it("shows ohne for no Weg", () => {
    render(<ChannelHarness initial={null} />);

    expect(channelSelect()).toHaveDisplayValue("ohne");
  });

  it("gives the chosen Weg", async () => {
    render(<ChannelHarness initial="Funk" />);

    await userEvent.selectOptions(channelSelect(), "Telefon");

    expect(chosenChannel()).toBe('"Telefon"');
  });

  it("gives no Weg for ohne", async () => {
    render(<ChannelHarness initial="Funk" />);

    await userEvent.selectOptions(channelSelect(), "ohne");

    expect(chosenChannel()).toBe("null");
  });

  it("shows a Weg it does not offer in the text field, leaving the focus alone", () => {
    render(<ChannelHarness initial="Melder" />);

    expect(channelField()).toHaveValue("Melder");
    expect(channelField()).not.toHaveFocus();
  });

  it("keeps the text field for a Weg given later once it is emptied", async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <EntryChannelSelect value="Funk" onChange={onChange} />,
    );
    rerender(<EntryChannelSelect value="Melder" onChange={onChange} />);

    await userEvent.clear(channelField());
    expect(onChange).toHaveBeenLastCalledWith(null);
    rerender(<EntryChannelSelect value={null} onChange={onChange} />);

    expect(channelField()).toHaveValue("");
  });

  it("goes back from a Weg it does not offer to the choice with Funk on ×", async () => {
    render(<ChannelHarness initial="Melder" />);

    await userEvent.click(backToChoice());

    expect(channelSelect()).toHaveDisplayValue("Funk");
    expect(chosenChannel()).toBe('"Funk"');
  });

  it("opens an empty text field with the focus on Andere …", async () => {
    render(<ChannelHarness initial="Funk" />);

    await userEvent.selectOptions(channelSelect(), "Andere …");

    expect(channelField()).toHaveValue("");
    expect(channelField()).toHaveFocus();
    expect(chosenChannel()).toBe("null");
    await userEvent.type(channelField(), "Melder");
    expect(chosenChannel()).toBe('"Melder"');
  });

  it("brings back the Weg chosen before Andere … on ×, with the focus", async () => {
    render(<ChannelHarness initial="Funk" />);

    await userEvent.selectOptions(channelSelect(), "Telefon");
    await userEvent.selectOptions(channelSelect(), "Andere …");
    await userEvent.type(channelField(), "Melder");
    await userEvent.click(backToChoice());

    expect(channelSelect()).toHaveDisplayValue("Telefon");
    expect(channelSelect()).toHaveFocus();
    expect(chosenChannel()).toBe('"Telefon"');
  });

  it("turns into the text field once given a Weg it does not offer", () => {
    const { rerender } = render(
      <EntryChannelSelect value="Funk" onChange={() => {}} />,
    );

    rerender(<EntryChannelSelect value="Melder" onChange={() => {}} />);

    expect(channelField()).toHaveValue("Melder");
  });

  it("goes back to the Weg it had before on × at a Weg given later", async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <EntryChannelSelect value="Telefon" onChange={onChange} />,
    );
    rerender(<EntryChannelSelect value="Melder" onChange={onChange} />);

    await userEvent.click(backToChoice());

    expect(onChange).toHaveBeenCalledWith("Telefon");
  });
});

/** Hält Von, wie es der Eingabebereich tut, und zeigt es zum Prüfen. */
function FieldHarness({
  initial = null,
  options,
  lastUsed = {},
  onSubmit,
}: {
  initial?: string | null;
  options: string[];
  lastUsed?: LastUsed;
  onSubmit?: (value: string | null) => void;
}) {
  const [sender, setSender] = useState(initial);
  return (
    <>
      <EntryRouteField
        label="Von"
        value={sender}
        onChange={setSender}
        options={options}
        lastUsed={lastUsed}
        onSubmit={onSubmit}
      />
      <output>{JSON.stringify(sender)}</output>
    </>
  );
}

const row = () => screen.getByRole("group", { name: "Von" });
const field = () => within(row()).getByRole("combobox", { name: "Von" });
const chip = (name: string) => within(row()).getByRole("checkbox", { name });
const chipNames = () =>
  within(row())
    .queryAllByRole("checkbox")
    .map((c) => (c as HTMLInputElement).labels?.[0]?.textContent);
const chosenSender = () => screen.getByRole("status").textContent;
const suggestions = () =>
  within(screen.getByRole("listbox"))
    .getAllByRole("option")
    .map((option) => option.textContent);

const CORRESPONDENTS = ["UHSt 1", "UHSt 2", "EAL", "RK LB 83-1"];

describe("EntryRouteField", () => {
  it("shows the chosen value in the field", () => {
    render(<FieldHarness initial="EAL" options={CORRESPONDENTS} />);

    expect(field()).toHaveValue("EAL");
  });

  it("gives what is typed", async () => {
    render(<FieldHarness options={CORRESPONDENTS} />);

    await userEvent.type(field(), "Neu");

    expect(chosenSender()).toBe('"Neu"');
  });

  it("gives no value once the field is emptied", async () => {
    render(<FieldHarness initial="EAL" options={CORRESPONDENTS} />);

    await userEvent.clear(field());

    expect(chosenSender()).toBe("null");
  });

  it("suggests nothing before anything is typed", async () => {
    render(<FieldHarness options={CORRESPONDENTS} />);

    await userEvent.click(field());

    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it.each([
    ["2", ["UHSt 2"]],
    ["uh", ["UHSt 1", "UHSt 2"]],
    ["83", ["RK LB 83-1"]],
  ])(
    "suggests the values containing %s in any case",
    async (typed, expected) => {
      render(<FieldHarness options={CORRESPONDENTS} />);

      await userEvent.type(field(), typed);

      expect(suggestions()).toEqual(expected);
    },
  );

  it("takes the marked suggestion on Enter, without submitting", async () => {
    const onSubmit = vi.fn();
    render(<FieldHarness options={CORRESPONDENTS} onSubmit={onSubmit} />);

    await userEvent.type(field(), "83{ArrowDown}{Enter}");

    expect(field()).toHaveValue("RK LB 83-1");
    expect(chosenSender()).toBe('"RK LB 83-1"');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it.each([
    ["the typed value", "Neu", "Neu"],
    ["the marked suggestion", "2{ArrowDown}", "UHSt 2"],
  ])("submits %s on Strg+Enter", async (_, typed, submitted) => {
    const onSubmit = vi.fn();
    render(<FieldHarness options={CORRESPONDENTS} onSubmit={onSubmit} />);

    await userEvent.type(field(), `${typed}{Control>}{Enter}{/Control}`);

    expect(onSubmit).toHaveBeenCalledWith(submitted);
  });

  describe("the chips", () => {
    it("are none while nothing was used on this device", () => {
      render(<FieldHarness options={CORRESPONDENTS} />);

      expect(chipNames()).toEqual([]);
    });

    it("are the three values used last, the latest first", () => {
      render(
        <FieldHarness
          options={CORRESPONDENTS}
          lastUsed={{ eal: 1, "uhst 2": 4, "uhst 1": 2, "rk lb 83-1": 3 }}
        />,
      );

      expect(chipNames()).toEqual(["UHSt 2", "RK LB 83-1", "UHSt 1"]);
    });

    it("leave out a value used once but no longer among the values", () => {
      render(
        <FieldHarness options={["EAL"]} lastUsed={{ eal: 1, "elw 1": 2 }} />,
      );

      expect(chipNames()).toEqual(["EAL"]);
    });

    it("put the value into the field on a tap", async () => {
      render(<FieldHarness options={CORRESPONDENTS} lastUsed={{ eal: 1 }} />);

      await userEvent.click(chip("EAL"));

      expect(chosenSender()).toBe('"EAL"');
      expect(field()).toHaveValue("EAL");
      expect(chip("EAL")).toBeChecked();
    });

    it("empty the field on a second tap", async () => {
      render(<FieldHarness options={CORRESPONDENTS} lastUsed={{ eal: 1 }} />);

      await userEvent.click(chip("EAL"));
      await userEvent.click(chip("EAL"));

      expect(chosenSender()).toBe("null");
      expect(field()).toHaveValue("");
    });

    it("show a value in another spelling as chosen", () => {
      render(
        <FieldHarness
          initial="UHST 2"
          options={CORRESPONDENTS}
          lastUsed={{ "uhst 2": 1 }}
        />,
      );

      expect(chip("UHSt 2")).toBeChecked();
    });
  });
});
