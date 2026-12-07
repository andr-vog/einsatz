import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@/test/render";
import { type BoardItem, UhsBoard } from "./UhsBoard";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const sections = [
  { id: "s1", name: "Sichtung", places: null, color: "gray" as const },
  { id: "s2", name: "Behandlung liegend", places: 1, color: "red" as const },
];

const now = new Date().toISOString();
const records: BoardItem[] = [
  {
    id: "r1",
    number: 12,
    kindLabel: "Patientenprotokoll",
    inUhsSince: now,
    inSectionSince: null,
    sectionId: null,
  },
  {
    id: "r2",
    number: 13,
    kindLabel: "Patientenprotokoll",
    inUhsSince: now,
    inSectionSince: now,
    sectionId: "s2",
  },
];

const column = (name: string) => screen.getByTestId(`bereich-${name}`);

describe("UhsBoard", () => {
  it("shows the entrance and each section with its occupancy, full in red", () => {
    render(
      <UhsBoard sections={sections} records={records} hrefBase="/patienten/" />,
    );
    expect(within(column("Eingang")).getByText("P 12")).toBeInTheDocument();
    expect(
      within(column("Behandlung liegend")).getByLabelText("belegt 1/1"),
    ).toBeInTheDocument();
    expect(within(column("Sichtung")).getByText("leer")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /P 13/ })).toHaveAttribute(
      "href",
      "/patienten/13",
    );
  });

  it("shows announced patients first, with vehicle and times, not as a link", () => {
    render(
      <UhsBoard
        sections={sections}
        records={records}
        announced={[
          {
            id: "r9",
            label: "P 20",
            detail: "Patientenprotokoll",
            source: "RTW 1/83-1",
            announcedAt: "2026-12-06T10:42:00Z",
            expectedAt: "2026-12-06T10:52:00Z",
            incident: false,
          },
        ]}
        hrefBase="/patienten/"
      />,
    );
    const announced = column("Angekündigt");
    expect(within(announced).getByText("P 20")).toBeInTheDocument();
    expect(
      within(announced).getByText(
        "RTW 1/83-1 · gemeldet 11:42 · Eintreffen ca. 11:52",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /P 20/ })).toBeNull();
  });

  it("lets the UHS mark an Einsatz handed over by the Einsatzleitung as done", async () => {
    const onFinishHandover = vi.fn(async () => ({}));
    const handed = {
      id: "i3",
      label: "E 3",
      detail: "Läufer km 23",
      source: "RTW 1/83-1",
      announcedAt: "2026-12-06T10:42:00Z",
      expectedAt: null,
      incident: true,
    };
    const { rerender } = render(
      <UhsBoard
        sections={sections}
        records={records}
        announced={[handed]}
        hrefBase="/patienten/"
        onFinishHandover={onFinishHandover}
      />,
    );
    expect(
      within(column("Angekündigt")).getByText("Läufer km 23"),
    ).toBeInTheDocument();
    expect(
      within(column("Angekündigt")).getByText(/RTW 1\/83-1 · übergeben/),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "E 3 erledigt" }));
    expect(onFinishHandover).toHaveBeenCalledWith("i3");

    rerender(
      <UhsBoard
        sections={sections}
        records={records}
        announced={[handed]}
        hrefBase="/patienten/"
      />,
    );
    expect(screen.queryByRole("button", { name: "E 3 erledigt" })).toBeNull();
  });

  it("admits the patient of a handed over Einsatz and opens the new protocol", async () => {
    const onAdmitHandover = vi.fn(async () => ({ number: 7 }));
    render(
      <UhsBoard
        sections={sections}
        records={records}
        announced={[
          {
            id: "i3",
            label: "E 3",
            detail: "Läufer km 23",
            source: "RTW 1/83-1",
            announcedAt: "2026-12-06T10:42:00Z",
            expectedAt: null,
            incident: true,
          },
        ]}
        hrefBase="/patienten/"
        onAdmitHandover={onAdmitHandover}
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Patient aus E 3 aufnehmen" }),
    );
    expect(onAdmitHandover).toHaveBeenCalledWith("i3");
    expect(push).toHaveBeenCalledWith("/patienten/7");
  });

  it("leaves out „Angekündigt“ while no one is announced", () => {
    render(
      <UhsBoard sections={sections} records={records} hrefBase="/patienten/" />,
    );
    expect(screen.queryByTestId("bereich-Angekündigt")).toBeNull();
  });

  it("offers no moving and no management when only reading", () => {
    render(
      <UhsBoard sections={sections} records={records} hrefBase="/patienten/" />,
    );
    expect(screen.queryByRole("button", { name: "Verlegen" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Bereiche verwalten" }),
    ).toBeNull();
  });

  it("moves a patient to another section and shows an error", async () => {
    const onPlace = vi.fn(async () => ({ error: "Geht nicht." }));
    render(
      <UhsBoard
        sections={sections}
        records={records}
        hrefBase="/patienten/"
        onPlace={onPlace}
      />,
    );
    await userEvent.click(
      within(column("Eingang")).getByRole("button", { name: "Verlegen" }),
    );
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Sichtung" }),
    );
    expect(onPlace).toHaveBeenCalledWith("r1", "s1");
    expect(await screen.findByText("Geht nicht.")).toBeInTheDocument();
  });

  it("admits a new patient into a section", async () => {
    const onAdmit = vi.fn(async () => ({ number: 14 }));
    render(
      <UhsBoard
        sections={sections}
        records={records}
        hrefBase="/patienten/"
        onAdmit={onAdmit}
      />,
    );
    await userEvent.click(
      within(column("Sichtung")).getByRole("button", {
        name: "+ Patient hier aufnehmen",
      }),
    );
    expect(onAdmit).toHaveBeenCalledWith("s1");
  });
});
