import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { DisclosureSearch } from "./DisclosureSearch";

const HIT = {
  frameOperationId: "00000000-0000-4000-8000-00000000000a",
  frameOperationName: "Stadtlauf",
  number: 12,
  kind: "kleines-protokoll",
  createdAt: "2026-12-05T09:00:00.000Z",
  name: "Max Müller",
  birthDate: "1980-12-05",
};

describe("DisclosureSearch", () => {
  it("searches by surname, first name and birth date and links each hit to the record and its Auskunft", async () => {
    const onSearch = vi.fn(async () => ({ hits: [HIT] }));
    render(<DisclosureSearch onSearch={onSearch} />);

    await userEvent.type(screen.getByLabelText(/Nachname/), "Müller");
    await userEvent.type(screen.getByLabelText("Vorname"), "Max");
    await userEvent.click(screen.getByRole("button", { name: "Suchen" }));

    expect(onSearch).toHaveBeenCalledWith({
      nachname: "Müller",
      vorname: "Max",
      geburtsdatum: "",
    });
    expect(await screen.findByText("Max Müller")).toBeInTheDocument();
    expect(screen.getByText("geb. 05.12.1980")).toBeInTheDocument();
    expect(screen.getByText(/P 12 · Kleines Protokoll/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ansehen" })).toHaveAttribute(
      "href",
      `/rahmeneinsaetze/${HIT.frameOperationId}/patienten/12`,
    );
    expect(
      screen.getByRole("link", { name: "Auskunft (PDF)" }),
    ).toHaveAttribute("href", `/patientenauskunft/${HIT.frameOperationId}/12`);
  });

  it("says when nothing was found, and shows an error", async () => {
    const onSearch = vi
      .fn()
      .mockResolvedValueOnce({ hits: [] })
      .mockResolvedValueOnce({
        error: "Der Nachname braucht mindestens zwei Zeichen.",
      });
    render(<DisclosureSearch onSearch={onSearch} />);

    await userEvent.type(screen.getByLabelText(/Nachname/), "Mü");
    await userEvent.click(screen.getByRole("button", { name: "Suchen" }));
    expect(
      await screen.findByText("Keine Protokolle gefunden."),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Suchen" }));
    expect(
      await screen.findByText("Der Nachname braucht mindestens zwei Zeichen."),
    ).toBeInTheDocument();
  });
});
