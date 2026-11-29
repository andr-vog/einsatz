import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { IncidentForm } from "./IncidentForm";

const SITES = [{ id: "s1", label: "UHSt 3" }];

const submitted = (onSubmit: ReturnType<typeof vi.fn>) =>
  onSubmit.mock.calls.at(-1)?.[0];

describe("IncidentForm", () => {
  it("hands over a new Einsatz with all its details", async () => {
    const onSubmit = vi.fn(async () => ({}));
    render(
      <IncidentForm
        siteOptions={SITES}
        submitLabel="Einsatz eröffnen"
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    );

    await userEvent.type(screen.getByLabelText(/Bezeichnung/), "Läufer km 23");
    await userEvent.type(screen.getByLabelText("Stichwort"), "RD 1");
    await userEvent.type(screen.getByLabelText("Ort"), "Hauptstraße 23");
    await userEvent.type(screen.getByLabelText("Melder"), "Posten 5");
    await userEvent.type(screen.getByLabelText("Freitext"), "Gestürzt");
    await userEvent.click(
      screen.getByRole("combobox", { name: "Einsatzstelle auf der Karte" }),
    );
    await userEvent.click(
      screen.getByRole("option", {
        name: "Neues Zeichen an der Adresse, sonst in der Kartenmitte",
      }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Einsatz eröffnen" }),
    );

    expect(submitted(onSubmit)).toEqual({
      title: "Läufer km 23",
      keyword: "RD 1",
      address: "Hauptstraße 23",
      reporter: "Posten 5",
      reportedAt: null,
      site: "new",
      freeText: "Gestürzt",
    });
  });

  it("takes an existing Kartenzeichen as Einsatzstelle and an earlier reporting time", async () => {
    const onSubmit = vi.fn(async () => ({}));
    render(
      <IncidentForm
        siteOptions={SITES}
        submitLabel="Einsatz eröffnen"
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    );
    await userEvent.type(screen.getByLabelText(/Bezeichnung/), "Läufer");
    await userEvent.click(
      screen.getByRole("combobox", { name: "Einsatzstelle auf der Karte" }),
    );
    await userEvent.click(screen.getByRole("option", { name: "UHSt 3" }));
    await userEvent.type(screen.getByLabelText(/Gemeldet um/), "00:01");
    await userEvent.click(
      screen.getByRole("button", { name: "Einsatz eröffnen" }),
    );

    const values = submitted(onSubmit);
    expect(values.site).toEqual({ mapSymbolId: "s1" });
    expect(new Date(values.reportedAt).getMinutes()).toBe(1);
  });

  it("shows the error and keeps the input", async () => {
    render(
      <IncidentForm
        siteOptions={[]}
        submitLabel="Einsatz eröffnen"
        onSubmit={async () => ({
          error: "Die Bezeichnung darf nicht leer sein.",
        })}
        onCancel={() => {}}
      />,
    );
    await userEvent.type(screen.getByLabelText("Stichwort"), "RD 1");
    await userEvent.click(
      screen.getByRole("button", { name: "Einsatz eröffnen" }),
    );

    expect(
      await screen.findByText("Die Bezeichnung darf nicht leer sein."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Stichwort")).toHaveValue("RD 1");
  });

  it("edits without free text and keeps the reporting time when it is untouched", async () => {
    const onSubmit = vi.fn(async () => ({}));
    render(
      <IncidentForm
        initial={{
          title: "Läufer",
          keyword: null,
          address: null,
          reporter: null,
          reportedAt: "2026-11-28T22:50:00.000Z",
          reportedTime: "23:50",
        }}
        siteOptions={SITES}
        currentSiteId="s1"
        submitLabel="Speichern"
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    );

    expect(screen.queryByLabelText("Freitext")).toBeNull();
    expect(
      screen.queryByRole("option", {
        name: "Neues Zeichen an der Adresse, sonst in der Kartenmitte",
      }),
    ).toBeNull();
    await userEvent.clear(screen.getByLabelText(/Bezeichnung/));
    await userEvent.type(screen.getByLabelText(/Bezeichnung/), "Läufer km 24");
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));

    expect(submitted(onSubmit)).toMatchObject({
      title: "Läufer km 24",
      reportedAt: "2026-11-28T22:50:00.000Z",
      site: { mapSymbolId: "s1" },
    });
  });
});
