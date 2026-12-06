import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { NewSingleIncidentForm } from "./NewSingleIncidentForm";

describe("NewSingleIncidentForm", () => {
  it("puts the Einsatzstelle at the point chosen on the Lagekarte", async () => {
    const onCreate = vi.fn(async () => ({}));
    render(
      <NewSingleIncidentForm
        onCreate={onCreate}
        onLocate={async () => ({ error: "nicht gefunden" })}
        onCancel={() => {}}
        initialPosition={{ lat: 48.97864, lng: 9.28791 }}
      />,
    );

    await userEvent.type(screen.getByLabelText(/Bezeichnung/), "Brand");
    await userEvent.click(
      screen.getByRole("button", { name: "Einsatz anlegen" }),
    );

    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        site: { lat: 48.97864, lng: 9.28791 },
        address: "48.97864, 9.28791",
      }),
    );
  });

  it("creates an Einsatz from the fields of the Einsatz form, without Abschnitt or Kartenzeichen", async () => {
    const onCreate = vi.fn(async () => ({}));
    render(
      <NewSingleIncidentForm
        onCreate={onCreate}
        onLocate={async () => ({ error: "nicht gefunden" })}
        onCancel={() => {}}
      />,
    );
    expect(screen.queryByLabelText("Abschnitt")).toBeNull();

    await userEvent.type(
      screen.getByLabelText(/Bezeichnung/),
      "Brand Gartenhaus",
    );
    await userEvent.type(screen.getByLabelText("Stichwort"), "B 1");
    await userEvent.type(screen.getByLabelText("Freitext"), "Rauch sichtbar");
    await userEvent.click(
      screen.getByRole("button", { name: "Einsatz anlegen" }),
    );

    expect(onCreate).toHaveBeenCalledWith({
      title: "Brand Gartenhaus",
      keyword: "B 1",
      address: null,
      reporter: null,
      reportedAt: null,
      site: null,
      freeText: "Rauch sichtbar",
      exercise: false,
    });
  });

  it("creates an exercise when Übung/Test is ticked", async () => {
    const onCreate = vi.fn(async () => ({}));
    render(
      <NewSingleIncidentForm
        onCreate={onCreate}
        onLocate={async () => ({ error: "nicht gefunden" })}
        onCancel={() => {}}
      />,
    );
    await userEvent.type(screen.getByLabelText(/Bezeichnung/), "Brand");
    await userEvent.click(
      screen.getByRole("checkbox", { name: /Übung\/Test/ }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Einsatz anlegen" }),
    );
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Brand", exercise: true }),
    );
  });

  it("puts the Einsatzstelle at the address found on the map", async () => {
    const onCreate = vi.fn(async () => ({}));
    const onLocate = vi.fn(async () => ({
      hit: { label: "Marktplatz 1, Großbottwar", lat: 49, lng: 9.29 },
    }));
    render(
      <NewSingleIncidentForm
        onCreate={onCreate}
        onLocate={onLocate}
        onCancel={() => {}}
      />,
    );

    await userEvent.type(screen.getByLabelText(/Bezeichnung/), "Brand");
    await userEvent.type(screen.getByLabelText("Ort"), "Marktplatz 1");
    await userEvent.click(
      screen.getByRole("button", { name: "Auf Karte suchen" }),
    );
    expect(
      await screen.findByText(/Gefunden: Marktplatz 1/),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Einsatz anlegen" }),
    );

    expect(onLocate).toHaveBeenCalledWith("Marktplatz 1");
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ site: { lat: 49, lng: 9.29 } }),
    );
  });

  it("shows a refusal in the form", async () => {
    render(
      <NewSingleIncidentForm
        onCreate={async () => ({
          error: "Die Bezeichnung darf nicht leer sein.",
        })}
        onLocate={async () => ({ error: "x" })}
        onCancel={() => {}}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Einsatz anlegen" }),
    );
    expect(
      await screen.findByText("Die Bezeichnung darf nicht leer sein."),
    ).toBeInTheDocument();
  });
});
