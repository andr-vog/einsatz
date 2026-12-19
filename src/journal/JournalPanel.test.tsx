import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";
import { buttonColor } from "@/test/button-color";
import { act, cleanup, render, screen, within } from "@/test/render";
import type { JournalEntryType } from "./entry-type";
import { entry } from "./JournalEntry.fixtures";
import {
  JournalPanel,
  type JournalPanelProps,
  NO_PATIENT_DATA,
} from "./JournalPanel";
import {
  addButton,
  chooseAction,
  correctionField,
  correctionForm,
  newEntry,
  newEntryField,
  panelProps,
  setup,
} from "./JournalPanel.fixtures";
import { clearOfflineQueue, QUEUE_STORAGE_FAILED } from "./offline-queue";

const SAVE_ERROR = "Speichern fehlgeschlagen. Bitte erneut versuchen.";
const CORRESPONDENTS = ["UHSt 2", "EAL", "Leitstelle", "Deichwache"];
const ROUTED = { sender: "UHSt 2", recipient: "EAL", channel: "Funk" };

const chipRow = (label: "Von" | "An", form = newEntry()) =>
  within(form).getByRole("group", { name: label });
const chipNames = (label: "Von" | "An", form = newEntry(), checked?: true) =>
  within(chipRow(label, form))
    .queryAllByRole("checkbox", { checked })
    .map((c) => (c as HTMLInputElement).labels?.[0]?.textContent);
const routeField = (label: "Von" | "An", form = newEntry()) =>
  within(chipRow(label, form)).getByRole("combobox", { name: label });
/** Tippt einen Wert in Von oder An, ohne einen Vorschlag zu übernehmen. */
async function typeRoute(
  label: "Von" | "An",
  value: string,
  form = newEntry(),
) {
  await userEvent.clear(routeField(label, form));
  await userEvent.type(routeField(label, form), `${value}{Escape}`);
}
const channelSelect = (form = newEntry()) =>
  within(form).getByRole("combobox", { name: "Weg" });
const saveButton = () =>
  within(correctionForm()).getByRole("button", { name: "Speichern" });
const dismissButton = () =>
  screen.getByRole("button", { name: "Meldung schließen" });

async function openAnnulment(number: number) {
  await chooseAction(number, "Annullieren …");
  return screen.findByRole("dialog", {
    name: `Eintrag #${number} annullieren`,
  });
}
const annulButton = (dialog: HTMLElement) =>
  within(dialog).getByRole("button", { name: "Annullieren" });

async function add(
  text: string,
  { sender, recipient }: { sender?: string; recipient?: string } = {},
) {
  if (sender) await typeRoute("Von", sender);
  if (recipient) await typeRoute("An", recipient);
  await userEvent.type(newEntryField(), text);
  await userEvent.click(addButton());
}

async function correct(text: string) {
  await chooseAction(1, "Korrigieren");
  await userEvent.clear(correctionField());
  await userEvent.type(correctionField(), text);
  await userEvent.click(saveButton());
}

/** Wie ein Neuladen der Seite: ein neues Panel, der Browser-Speicher bleibt. */
function reload(over: Partial<JournalPanelProps> = {}) {
  cleanup();
  return setup({ correspondents: CORRESPONDENTS, ...over });
}

const failing = () =>
  vi.fn(async () => {
    throw new Error("offline");
  });
const rejecting = (error: string) => vi.fn(async () => ({ error }));

const twoEntries = [
  entry({ id: "e1", number: 1, text: "Deich hält" }),
  entry({ id: "e2", number: 2, text: "Pegel steigt" }),
];

describe("JournalPanel", () => {
  it("adds Neuer Eintrag, starting without Von and An and with Weg Funk, and empties it", async () => {
    const props = setup({ correspondents: CORRESPONDENTS });

    expect(routeField("Von")).toHaveValue("");
    expect(routeField("An")).toHaveValue("");
    expect(channelSelect()).toHaveDisplayValue("Funk");
    await add("Neue Lage");

    expect(props.onAdd).toHaveBeenCalledWith({
      text: "Neue Lage",
      sender: null,
      recipient: null,
      channel: "Funk",
    });
    expect(newEntryField()).toHaveValue("");
  });

  it("hides the automatic entries when the filter is enabled, keeping the others", async () => {
    const types: JournalEntryType[] = [
      "manuell",
      "rahmeneinsatz-eröffnet",
      "rahmeneinsatz-geschlossen",
      "stelle-angelegt",
      "stelle-umbenannt",
      "stärkemeldung",
      "gesamtstärke-gemeldet",
    ];
    setup({
      entries: types.map((type, i) =>
        entry({ id: type, number: i + 1, type, text: type }),
      ),
    });

    const shownTypes = () => types.filter((t) => screen.queryByText(t));
    expect(shownTypes()).toEqual(types);

    await userEvent.click(screen.getByLabelText(/automatische ausblenden/i));

    expect(shownTypes()).toEqual([
      "manuell",
      "stelle-umbenannt",
      "stärkemeldung",
      "gesamtstärke-gemeldet",
    ]);
  });

  it("says how to show the entries when all of them are hidden as automatic", async () => {
    setup({
      entries: [
        entry({
          id: "a",
          number: 1,
          type: "rahmeneinsatz-eröffnet",
          text: "eröffnet",
        }),
      ],
    });
    const hint =
      "Nur automatische Einträge. Zum Zeigen „Automatische ausblenden“ abwählen.";
    expect(screen.queryByText(hint)).toBeNull();

    await userEvent.click(screen.getByLabelText(/automatische ausblenden/i));

    expect(screen.getByText(hint)).toBeVisible();
  });

  it("hands out the Neuer Eintrag field through newEntryRef", () => {
    const newEntryRef = createRef<HTMLTextAreaElement>();
    setup({ newEntryRef });
    expect(newEntryRef.current).toBe(newEntryField());
  });

  // Am Desktop scrollt nur die Liste; das Feld steht fest darunter
  // (situation-workspace.css).
  it("keeps Neuer Eintrag and its button outside the scrolling list", () => {
    setup();
    const list = screen
      .getByText("Deich hält")
      .closest(".journal-entries") as HTMLElement | null;
    expect(list).not.toBeNull();
    expect(list).not.toContainElement(newEntryField());
    expect(list).not.toContainElement(addButton());
  });

  it("shows an entry and a correspondent from another device without reloading", async () => {
    const props = panelProps({ correspondents: ["EAL"] });
    const { rerender } = render(<JournalPanel {...props} />);

    rerender(
      <JournalPanel
        {...props}
        entries={[
          ...props.entries,
          entry({ id: "e2", number: 2, text: "RTW unterwegs" }),
        ]}
        correspondents={["EAL", "Leitstelle"]}
      />,
    );

    expect(screen.getByText("RTW unterwegs")).toBeInTheDocument();
    await userEvent.type(routeField("Von"), "leit");
    expect(
      within(screen.getByRole("listbox"))
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Leitstelle"]);
  });

  describe("scrolling", () => {
    let scrollIntoView: MockInstance<Element["scrollIntoView"]>;

    beforeEach(() => {
      scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
    });

    afterEach(() => scrollIntoView.mockRestore());

    const listEnd = () =>
      document.querySelector(".journal-entries")?.lastElementChild;

    it("brings the end of the list and Neuer Eintrag into view once it becomes visible", () => {
      const { rerender } = render(
        <JournalPanel {...panelProps({ visible: false })} />,
      );
      expect(scrollIntoView).not.toHaveBeenCalled();

      rerender(<JournalPanel {...panelProps({ visible: true })} />);

      expect(scrollIntoView.mock.contexts).toEqual([listEnd(), newEntry()]);
    });

    it("scrolls to the end after adding an entry, and follows it when it arrives", async () => {
      const props = panelProps();
      const { rerender } = render(<JournalPanel {...props} />);
      scrollIntoView.mockClear();

      await add("Pegel steigt");
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "end" });
      scrollIntoView.mockClear();

      rerender(
        <JournalPanel
          {...props}
          entries={[...props.entries, entry({ id: "e2", number: 2 })]}
        />,
      );

      expect(scrollIntoView).toHaveBeenCalledWith({ block: "end" });
    });

    it("brings the error and Eintrag hinzufügen into view when adding fails", async () => {
      setup({ onAdd: failing() });
      await userEvent.type(newEntryField(), "Neue Lage");
      scrollIntoView.mockClear();

      await userEvent.click(addButton());
      await screen.findByRole("alert");

      expect(scrollIntoView.mock.contexts.at(-1)).toBe(newEntry());
      expect(scrollIntoView.mock.calls.at(-1)).toEqual([{ block: "end" }]);
    });
  });
});

describe("JournalPanel – Korrigieren", () => {
  it("corrects an entry in place, prefilled with it, and closes once saved", async () => {
    const props = setup({
      entries: [entry(ROUTED)],
      correspondents: CORRESPONDENTS,
    });
    await chooseAction(1, "Korrigieren");

    expect(correctionField()).toHaveValue("Deich hält");
    expect(routeField("Von", correctionForm())).toHaveValue("UHSt 2");
    expect(routeField("An", correctionForm())).toHaveValue("EAL");
    expect(props.onCorrect).not.toHaveBeenCalled();

    await userEvent.clear(correctionField());
    await userEvent.type(correctionField(), "Deich hält nicht");
    await userEvent.selectOptions(channelSelect(correctionForm()), "Telefon");
    await userEvent.click(saveButton());

    expect(props.onCorrect).toHaveBeenCalledWith("e1", {
      text: "Deich hält nicht",
      ...ROUTED,
      channel: "Telefon",
    });
    expect(screen.queryByLabelText("Korrektur")).toBeNull();
  });

  it("offers the chips of Neuer Eintrag in a correction, its own Von in the field", async () => {
    setup({ correspondents: CORRESPONDENTS });
    await add("benötigen RTW", { sender: "UHSt 2" });

    reload({ entries: [entry({ sender: "Leitstelle", recipient: null })] });
    await chooseAction(1, "Korrigieren");

    expect(chipNames("Von", correctionForm())).toEqual(["UHSt 2"]);
    expect(routeField("Von", correctionForm())).toHaveValue("Leitstelle");
  });
});

describe("JournalPanel – Antworten", () => {
  it("fills Neuer Eintrag with Von and An swapped and the Weg, focusing the text", async () => {
    setup({
      entries: [
        entry({ sender: "UHSt 2", recipient: "EAL", channel: "Telefon" }),
      ],
    });

    await userEvent.click(
      screen.getByRole("button", { name: "Antworten auf Eintrag #1" }),
    );

    expect(routeField("Von")).toHaveValue("EAL");
    expect(routeField("An")).toHaveValue("UHSt 2");
    expect(channelSelect()).toHaveDisplayValue("Telefon");
    expect(newEntryField()).toHaveFocus();
  });
});

describe("JournalPanel – Gesprächspartner", () => {
  const entries = [
    entry({ id: "e1", number: 1, text: "RTW frei", ...ROUTED }),
    entry({
      id: "e2",
      number: 2,
      text: "Pegel steigt",
      sender: "Leitstelle",
      recipient: "eal",
    }),
    entry({ id: "e3", number: 3, text: "Notiz ohne Partner" }),
  ];
  const partnerFilter = () =>
    screen.getByRole("combobox", { name: "Gesprächspartner" });
  const shownTexts = () =>
    ["RTW frei", "Pegel steigt", "Notiz ohne Partner"].filter((text) =>
      screen.queryByText(text),
    );

  async function filterBy(name: string) {
    await userEvent.click(partnerFilter());
    await userEvent.click(await screen.findByRole("option", { name }));
  }

  it("offers each Von and An of the entries once", async () => {
    setup({ entries });

    await userEvent.click(partnerFilter());

    expect(
      within(await screen.findByRole("listbox"))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["EAL", "Leitstelle", "UHSt 2"]);
  });

  it("shows only the entries from or to the chosen one, in any case", async () => {
    setup({ entries });

    await filterBy("EAL");
    expect(shownTexts()).toEqual(["RTW frei", "Pegel steigt"]);

    await filterBy("UHSt 2");
    expect(shownTexts()).toEqual(["RTW frei"]);
  });

  it("shows all entries again once cleared", async () => {
    setup({ entries });
    await filterBy("UHSt 2");

    await userEvent.click(screen.getByLabelText("Filter aufheben"));

    expect(shownTexts()).toEqual([
      "RTW frei",
      "Pegel steigt",
      "Notiz ohne Partner",
    ]);
  });
});

describe("JournalPanel – Annullieren", () => {
  it("asks for confirmation before annulling and annuls only once confirmed", async () => {
    const props = setup();
    const dialog = await openAnnulment(1);
    expect(props.onAnnul).not.toHaveBeenCalled();
    expect(within(dialog).getByText(/nicht rückgängig/)).toBeInTheDocument();
    const annullieren = annulButton(dialog);
    expect(buttonColor(annullieren)).toBe("red");
    await userEvent.click(annullieren);
    expect(props.onAnnul).toHaveBeenCalledWith("e1");
  });

  it("keeps the entry valid when the confirmation is cancelled", async () => {
    const props = setup();
    await openAnnulment(1);
    await userEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
    expect(props.onAnnul).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("annuls the entry whose menu was used, also one after another", async () => {
    const props = setup({ entries: twoEntries });
    await userEvent.click(annulButton(await openAnnulment(2)));
    await userEvent.click(annulButton(await openAnnulment(1)));
    expect(vi.mocked(props.onAnnul).mock.calls).toEqual([["e2"], ["e1"]]);
  });

  it("shows the reason in the still open confirmation when annulling is rejected", async () => {
    setup({ onAnnul: rejecting("Eintrag nicht gefunden.") });
    const dialog = await openAnnulment(1);
    await userEvent.click(annulButton(dialog));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Eintrag nicht gefunden.",
    );
  });
});

describe("JournalPanel – Reihenfolge und Weg je Gerät", () => {
  afterEach(() => vi.restoreAllMocks());

  it("keeps its own order in each Rahmeneinsatz", async () => {
    setup({ correspondents: CORRESPONDENTS });
    await add("benötigen RTW", { sender: "UHSt 2" });

    expect(chipNames("Von")).toEqual(["UHSt 2"]);

    reload({ frameOperationId: "op-2" });

    expect(chipNames("Von")).toEqual([]);
  });

  it("does not count a correction as a use", async () => {
    const props = setup({
      correspondents: CORRESPONDENTS,
      entries: [entry({ sender: "EAL", channel: "Funk" })],
    });
    await add("benötigen RTW", { sender: "UHSt 2", recipient: "EAL" });
    await chooseAction(1, "Korrigieren");

    await typeRoute("Von", "Leitstelle", correctionForm());
    await userEvent.selectOptions(
      channelSelect(correctionForm()),
      "Persönlich",
    );
    await userEvent.click(saveButton());
    expect(props.onCorrect).toHaveBeenCalled();

    reload();

    expect(chipNames("Von")).toEqual(["UHSt 2"]);
    expect(chipNames("An")).toEqual(["EAL"]);
    expect(channelSelect()).toHaveDisplayValue("Funk");
  });

  it("opens a correction with the entry's own Weg, not the remembered one", async () => {
    setup({ entries: [entry({ channel: "Funk" })] });
    await userEvent.selectOptions(channelSelect(), "Telefon");
    await add("Pegel steigt");

    await chooseAction(1, "Korrigieren");

    expect(channelSelect(correctionForm())).toHaveDisplayValue("Funk");
  });

  it.each(["Telefon", "ohne"])(
    "presets the Weg %s of the last new entry after reloading",
    async (option) => {
      setup();
      await userEvent.selectOptions(channelSelect(), option);
      await add("Deich hält");

      reload();

      expect(channelSelect()).toHaveDisplayValue(option);
    },
  );

  it("changes neither order nor remembered Weg when adding fails", async () => {
    setup({
      correspondents: CORRESPONDENTS,
      onAdd: rejecting("Der Rahmeneinsatz ist geschlossen."),
    });

    await userEvent.selectOptions(channelSelect(), "Telefon");
    await add("benötigen RTW", { sender: "UHSt 2" });
    await screen.findByRole("alert");

    expect(chipNames("Von")).toEqual([]);
    reload();
    expect(chipNames("Von")).toEqual([]);
    expect(channelSelect()).toHaveDisplayValue("Funk");
  });
});

describe("JournalPanel – Meldung, wenn das Speichern scheitert", () => {
  const failures = [
    ["a thrown failure as Speichern fehlgeschlagen", failing, SAVE_ERROR],
    [
      "a returned error word for word",
      () => rejecting("Der Rahmeneinsatz ist geschlossen."),
      "Der Rahmeneinsatz ist geschlossen.",
    ],
  ] as const;

  describe("in Neuer Eintrag", () => {
    it.each(failures)(
      "shows %s there alone, keeping the input",
      async (_, onAdd, message) => {
        setup({ onAdd: onAdd() });

        await chooseAction(1, "Korrigieren");
        await add("Neue Lage");

        const alert = await screen.findByRole("alert");
        expect(screen.getAllByRole("alert")).toHaveLength(1);
        expect(alert).toHaveTextContent(message);
        expect(newEntry()).toContainElement(alert);
        expect(newEntryField()).toHaveValue("Neue Lage");
      },
    );

    it.each([
      ["after the next successful save", () => userEvent.click(addButton())],
      ["on its ×", () => userEvent.click(dismissButton())],
    ])("drops the error %s", async (_, drop) => {
      setup({
        onAdd: vi
          .fn<JournalPanelProps["onAdd"]>()
          .mockRejectedValueOnce(new Error("offline"))
          .mockResolvedValue({}),
      });

      await add("Neue Lage");
      await screen.findByRole("alert");
      await drop();

      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  describe("in a correction", () => {
    it.each(failures)(
      "shows %s inside the corrected entry alone, keeping both inputs",
      async (_, onCorrect, message) => {
        setup({ onCorrect: onCorrect() });

        await userEvent.type(newEntryField(), "Entwurf");
        await correct("Neuer Text");

        const alert = await screen.findByRole("alert");
        expect(screen.getAllByRole("alert")).toHaveLength(1);
        expect(alert).toHaveTextContent(message);
        expect(correctionForm()).toContainElement(alert);
        expect(correctionField()).toHaveValue("Neuer Text");
        expect(newEntryField()).toHaveValue("Entwurf");
      },
    );

    it.each([
      [
        "on Abbrechen",
        async () => {
          await userEvent.click(
            within(correctionForm()).getByRole("button", { name: "Abbrechen" }),
          );
          await chooseAction(1, "Korrigieren");
        },
      ],
      ["on its ×", () => userEvent.click(dismissButton())],
    ])("drops the error %s", async (_, drop) => {
      setup({ onCorrect: failing() });

      await correct("Neuer Text");
      await screen.findByRole("alert");
      await drop();

      expect(screen.queryByRole("alert")).toBeNull();
    });

    it.each([
      ["fails", false],
      ["succeeds", true],
    ])(
      "leaves another correction opened meanwhile alone when the save %s",
      async (_, succeeds) => {
        const save = Promise.withResolvers<object>();
        setup({ entries: twoEntries, onCorrect: vi.fn(() => save.promise) });

        await correct("Neuer Text");
        await chooseAction(2, "Korrigieren");
        await act(async () =>
          succeeds ? save.resolve({}) : save.reject(new Error("offline")),
        );

        expect(correctionField()).toHaveValue("Pegel steigt");
        expect(screen.queryByRole("alert")).toBeNull();
      },
    );
  });
});

describe("the hint under a new entry", () => {
  it("reminds that Patientendaten belong in the Patientenprotokoll", () => {
    setup({ entries: [entry({ number: 1, text: "Gestürzt" })] });

    expect(newEntryField()).toHaveAccessibleDescription(NO_PATIENT_DATA);
  });
});

describe("a read-only JournalPanel", () => {
  it("lists the entries but offers neither a new entry nor corrections", () => {
    setup({
      entries: [entry({ number: 1, text: "Gestürzt" })],
      readOnly: true,
    });

    expect(screen.getByText("Gestürzt")).toBeInTheDocument();
    expect(screen.queryByLabelText("Neuer Eintrag")).toBeNull();
    expect(screen.queryByRole("button", { name: /Aktionen/ })).toBeNull();
  });
});

describe("JournalPanel without a connection (offline mode)", () => {
  afterEach(() => {
    cleanup();
    clearOfflineQueue();
    vi.restoreAllMocks();
  });

  it("keeps a new entry on the device, empties the field and shows it as waiting", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const props = setup({ offlineAuthor: "anna", entries: [] });

    await add("Pegel 4,20 m");

    expect(props.onAdd).not.toHaveBeenCalled();
    expect(newEntryField()).toHaveValue("");
    expect(screen.getByText("wartet auf Verbindung")).toBeInTheDocument();
    expect(screen.getByText("Pegel 4,20 m")).toBeInTheDocument();
  });

  it("keeps the text and says so when the entry can neither be sent nor stored", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("voll", "QuotaExceededError");
    });
    setup({ offlineAuthor: "anna", entries: [] });

    await add("Pegel 4,20 m");

    expect(newEntryField()).toHaveValue("Pegel 4,20 m");
    expect(screen.getByText(QUEUE_STORAGE_FAILED)).toBeInTheDocument();
    expect(screen.queryByText("wartet auf Verbindung")).toBeNull();
  });

  it("sends a new entry with its device data when online", async () => {
    const props = setup({ offlineAuthor: "anna" });

    await add("Neue Lage");

    expect(props.onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ text: "Neue Lage" }),
      { id: expect.any(String), recordedAt: null, author: "anna" },
    );
    expect(screen.queryByText("wartet auf Verbindung")).toBeNull();
  });
});
