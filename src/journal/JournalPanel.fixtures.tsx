import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { render, screen } from "@/test/render";
import { entry } from "./JournalEntry.fixtures";
import { JournalPanel, type JournalPanelProps } from "./JournalPanel";

export function panelProps(
  over: Partial<JournalPanelProps> = {},
): JournalPanelProps {
  return {
    frameOperationId: "op-1",
    target: { kind: "rahmeneinsatz", id: "op-1" },
    entries: [entry()],
    correspondents: [],
    onAdd: vi.fn(async () => ({})),
    onCorrect: vi.fn(async () => ({})),
    onAnnul: vi.fn(async () => ({})),
    visible: true,
    ...over,
  };
}

export function setup(over: Partial<JournalPanelProps> = {}) {
  const props = panelProps(over);
  render(<JournalPanel {...props} />);
  return props;
}

export const newEntryField = () => screen.getByLabelText("Neuer Eintrag");
/** Der Bereich „Neuer Eintrag" unter der Liste. */
export const newEntry = () =>
  newEntryField().closest(".journal-new-entry") as HTMLElement;
export const addButton = () =>
  screen.getByRole("button", { name: "Eintrag hinzufügen" });

export const correctionField = () => screen.getByLabelText("Korrektur");
/** Das Korrekturformular im Eintrag, getrennt von „Neuer Eintrag". */
export const correctionForm = () =>
  correctionField().closest("[data-entry]") as HTMLElement;

export async function chooseAction(number: number, name: string) {
  await userEvent.click(
    screen.getByRole("button", { name: `Aktionen für Eintrag #${number}` }),
  );
  await userEvent.click(await screen.findByRole("menuitem", { name }));
}
