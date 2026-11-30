import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { IncidentForm, type LocateResult } from "./IncidentForm";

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
      screen.getByRole("option", { name: "Neues Zeichen in der Kartenmitte" }),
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
      sectionId: null,
      freeText: "Gestürzt",
    });
  });

  describe("Abschnitt", () => {
    const SECTIONS = [
      { id: "a1", name: "Nord" },
      { id: "a2", name: "Süd" },
    ];
    const sectionSelect = () =>
      screen.getByRole("combobox", { name: "Abschnitt" });

    it("puts a new Einsatz into an Abschnitt", async () => {
      const onSubmit = vi.fn(async () => ({}));
      render(
        <IncidentForm
          siteOptions={[]}
          sections={SECTIONS}
          submitLabel="Einsatz eröffnen"
          onSubmit={onSubmit}
          onCancel={() => {}}
        />,
      );
      expect(sectionSelect()).toHaveValue("Kein Abschnitt");
      await userEvent.type(screen.getByLabelText(/Bezeichnung/), "Läufer");
      await userEvent.click(sectionSelect());
      await userEvent.click(screen.getByRole("option", { name: "Süd" }));
      await userEvent.click(
        screen.getByRole("button", { name: "Einsatz eröffnen" }),
      );

      expect(submitted(onSubmit).sectionId).toBe("a2");
    });

    it("keeps or releases the Abschnitt when editing", async () => {
      const onSubmit = vi.fn(async () => ({}));
      render(
        <IncidentForm
          initial={{
            title: "Läufer",
            keyword: null,
            address: null,
            reporter: null,
            reportedAt: "2026-11-29T13:05:00.000Z",
            reportedTime: "14:05",
            sectionId: "a1",
          }}
          siteOptions={[]}
          sections={SECTIONS}
          submitLabel="Speichern"
          onSubmit={onSubmit}
          onCancel={() => {}}
        />,
      );
      expect(sectionSelect()).toHaveValue("Nord");
      await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
      expect(submitted(onSubmit).sectionId).toBe("a1");

      await userEvent.click(sectionSelect());
      await userEvent.click(
        screen.getByRole("option", { name: "Kein Abschnitt" }),
      );
      await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
      expect(submitted(onSubmit).sectionId).toBeNull();
    });

    it("is not offered without Abschnitte", () => {
      render(
        <IncidentForm
          siteOptions={[]}
          submitLabel="Einsatz eröffnen"
          onSubmit={async () => ({})}
          onCancel={() => {}}
        />,
      );
      expect(screen.queryByRole("combobox", { name: "Abschnitt" })).toBeNull();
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
        name: "Neues Zeichen in der Kartenmitte",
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

  describe("„Auf Karte suchen“", () => {
    const HIT = { label: "Hauptstraße 23, Hamburg", lat: 53.55, lng: 10.01 };

    function renderSearching(
      onLocate: (
        address: string,
      ) => Promise<{ hit: typeof HIT } | { error: string }>,
    ) {
      const onSubmit = vi.fn(async () => ({}));
      render(
        <IncidentForm
          siteOptions={SITES}
          submitLabel="Einsatz eröffnen"
          onLocate={onLocate}
          onSubmit={onSubmit}
          onCancel={() => {}}
        />,
      );
      return onSubmit;
    }
    const search = () =>
      userEvent.click(screen.getByRole("button", { name: "Auf Karte suchen" }));
    const siteSelect = () =>
      screen.getByRole("combobox", { name: "Einsatzstelle auf der Karte" });

    it("searches only on request and only with an address", async () => {
      const onLocate = vi.fn(async () => ({ hit: HIT }));
      renderSearching(onLocate);

      expect(
        screen.getByRole("button", { name: "Auf Karte suchen" }),
      ).toBeDisabled();
      await userEvent.type(screen.getByLabelText("Ort"), "Hauptstraße 23");
      expect(onLocate).not.toHaveBeenCalled();

      await search();
      expect(onLocate).toHaveBeenCalledWith("Hauptstraße 23");
    });

    it("places the new Einsatzstelle exactly at the hit", async () => {
      const onSubmit = renderSearching(async () => ({ hit: HIT }));
      await userEvent.type(screen.getByLabelText(/Bezeichnung/), "Läufer");
      await userEvent.type(screen.getByLabelText("Ort"), "Hauptstraße 23");

      await search();

      expect(
        await screen.findByText("Gefunden: Hauptstraße 23, Hamburg"),
      ).toBeVisible();
      expect(siteSelect()).toHaveValue(
        "Neues Zeichen an der gefundenen Adresse",
      );
      await userEvent.click(
        screen.getByRole("button", { name: "Einsatz eröffnen" }),
      );
      expect(submitted(onSubmit).site).toEqual({ lat: 53.55, lng: 10.01 });
    });

    it("says when nothing was found and keeps the choice", async () => {
      const onSubmit = renderSearching(async () => ({
        error:
          "„Nirgendwo 1“ nicht im Umkreis von 25 km um die Kartenmitte gefunden.",
      }));
      await userEvent.type(screen.getByLabelText(/Bezeichnung/), "Läufer");
      await userEvent.type(screen.getByLabelText("Ort"), "Nirgendwo 1");

      await search();

      expect(
        await screen.findByText(
          "„Nirgendwo 1“ nicht im Umkreis von 25 km um die Kartenmitte gefunden.",
        ),
      ).toBeVisible();
      expect(siteSelect()).toHaveValue("Keine");
      await userEvent.click(
        screen.getByRole("button", { name: "Einsatz eröffnen" }),
      );
      expect(submitted(onSubmit).site).toBe("none");
    });

    it("forgets the hit when the address changes afterwards", async () => {
      renderSearching(async () => ({ hit: HIT }));
      await userEvent.type(screen.getByLabelText("Ort"), "Hauptstraße 23");
      await search();
      await screen.findByText("Gefunden: Hauptstraße 23, Hamburg");

      await userEvent.type(screen.getByLabelText("Ort"), "a");

      expect(screen.queryByText(/^Gefunden:/)).toBeNull();
      expect(siteSelect()).toHaveValue("Neues Zeichen in der Kartenmitte");
    });

    it.each([
      ["Grad und Minuten", "53° 33,065′ N, 9° 59,621′ O"],
      ["Dezimalgrad mit Komma", "53,55108 9,99368"],
      ["MGRS", "32U NE 65833 34035"],
    ])(
      "places the new Einsatzstelle exactly at a coordinate in %s, without searching",
      async (_, typed) => {
        const onLocate = vi.fn(async () => ({ hit: HIT }));
        const onSubmit = renderSearching(onLocate);
        await userEvent.type(screen.getByLabelText(/Bezeichnung/), "Läufer");
        await userEvent.type(screen.getByLabelText("Ort"), typed);

        await search();

        expect(onLocate).not.toHaveBeenCalled();
        expect(
          await screen.findByText(
            /^Koordinate erkannt: 53\.5510[89], 9\.9936[89]$/,
          ),
        ).toBeVisible();
        expect(siteSelect()).toHaveValue("Neues Zeichen an der Koordinate");
        await userEvent.click(
          screen.getByRole("button", { name: "Einsatz eröffnen" }),
        );
        const { site, address } = submitted(onSubmit);
        expect(site.lat).toBeCloseTo(53.55108, 4);
        expect(site.lng).toBeCloseTo(9.99368, 4);
        expect(address).toBe(typed);
      },
    );

    describe("with a What3Words address", () => {
      const W3W = "///gefüllt.kleiner.nachmittag";
      const RESOLVED = {
        hit: { label: W3W, lat: 53.55108, lng: 9.993684 },
        what3words: true as const,
        address:
          "Mönckebergstraße 7, 20095 Hamburg (///gefüllt.kleiner.nachmittag)",
      };

      it("asks nothing before the button is pressed", async () => {
        const onLocate = vi.fn(async () => RESOLVED);
        renderSearching(onLocate);
        await userEvent.type(screen.getByLabelText("Ort"), W3W);
        expect(onLocate).not.toHaveBeenCalled();
      });

      it("places the Einsatzstelle exactly at the square and notes the address in the Ort", async () => {
        const onLocate = vi.fn(async () => RESOLVED);
        const onSubmit = renderSearching(onLocate);
        await userEvent.type(screen.getByLabelText(/Bezeichnung/), "Läufer");
        await userEvent.type(screen.getByLabelText("Ort"), W3W);

        await search();

        expect(onLocate).toHaveBeenCalledWith(W3W);
        expect(await screen.findByText(`What3Words: ${W3W}`)).toBeVisible();
        expect(screen.getByLabelText("Ort")).toHaveValue(RESOLVED.address);
        expect(siteSelect()).toHaveValue(
          "Neues Zeichen an der What3Words-Adresse",
        );
        await userEvent.click(
          screen.getByRole("button", { name: "Einsatz eröffnen" }),
        );
        expect(submitted(onSubmit)).toMatchObject({
          address: RESOLVED.address,
          site: { lat: 53.55108, lng: 9.993684 },
        });
      });

      it("keeps the square when the noted Ort is corrected afterwards", async () => {
        const onSubmit = renderSearching(async () => RESOLVED);
        await userEvent.type(screen.getByLabelText(/Bezeichnung/), "Läufer");
        await userEvent.type(screen.getByLabelText("Ort"), W3W);
        await search();
        await screen.findByText(`What3Words: ${W3W}`);

        await userEvent.type(screen.getByLabelText("Ort"), ", Hinterhof");

        expect(siteSelect()).toHaveValue(
          "Neues Zeichen an der What3Words-Adresse",
        );
        await userEvent.click(
          screen.getByRole("button", { name: "Einsatz eröffnen" }),
        );
        expect(submitted(onSubmit)).toMatchObject({
          address: `${RESOLVED.address}, Hinterhof`,
          site: { lat: 53.55108, lng: 9.993684 },
        });
      });

      it("says what went wrong, keeps the input and stays usable", async () => {
        const onSubmit = renderSearching(async () => ({
          error: "What3Words ist nicht eingerichtet.",
        }));
        await userEvent.type(screen.getByLabelText(/Bezeichnung/), "Läufer");
        await userEvent.type(screen.getByLabelText("Ort"), W3W);

        await search();

        expect(
          await screen.findByText("What3Words ist nicht eingerichtet."),
        ).toBeVisible();
        expect(screen.getByLabelText("Ort")).toHaveValue(W3W);
        expect(siteSelect()).toHaveValue("Keine");
        await userEvent.click(
          screen.getByRole("button", { name: "Einsatz eröffnen" }),
        );
        expect(submitted(onSubmit)).toMatchObject({
          address: W3W,
          site: "none",
        });
      });
    });

    it("searches three words without /// as an address, which they may be", async () => {
      const onLocate = vi.fn(async () => ({ hit: HIT }));
      renderSearching(onLocate);
      await userEvent.type(screen.getByLabelText("Ort"), "Joh.Seb.Bach");

      await search();

      expect(onLocate).toHaveBeenCalledWith("Joh.Seb.Bach");
    });

    it("searches whole numbers as an address", async () => {
      const onLocate = vi.fn(async () => ({ hit: HIT }));
      renderSearching(onLocate);
      await userEvent.type(screen.getByLabelText("Ort"), "Hauptstraße 12/3");

      await search();

      expect(onLocate).toHaveBeenCalledWith("Hauptstraße 12/3");
    });

    describe("when editing", () => {
      const W3W = "///gefüllt.kleiner.nachmittag";
      const RESOLVED = {
        hit: { label: W3W, lat: 53.55108, lng: 9.993684 },
        what3words: true as const,
        address: "Plan 1, 20095 Hamburg (///gefüllt.kleiner.nachmittag)",
      };

      function renderEditing(
        onLocate: (address: string) => Promise<LocateResult>,
      ) {
        const onSubmit = vi.fn(async () => ({}));
        render(
          <IncidentForm
            initial={{
              title: "Läufer",
              keyword: null,
              address: "Hauptstraße 23",
              reporter: null,
              reportedAt: "2026-11-29T13:05:00.000Z",
              reportedTime: "14:05",
            }}
            siteOptions={SITES}
            currentSiteId="s1"
            submitLabel="Speichern"
            onLocate={onLocate}
            onSubmit={onSubmit}
            onCancel={() => {}}
          />,
        );
        return onSubmit;
      }

      it("puts the Einsatzstelle at the What3Words square and notes it in the Ort", async () => {
        const onLocate = vi.fn(async () => RESOLVED);
        const onSubmit = renderEditing(onLocate);
        await userEvent.clear(screen.getByLabelText("Ort"));
        await userEvent.type(screen.getByLabelText("Ort"), W3W);
        expect(onLocate).not.toHaveBeenCalled();

        await search();

        expect(await screen.findByText(`What3Words: ${W3W}`)).toBeVisible();
        expect(screen.getByLabelText("Ort")).toHaveValue(RESOLVED.address);
        expect(siteSelect()).toHaveValue(
          "Einsatzstelle an die What3Words-Adresse",
        );
        await userEvent.click(
          screen.getByRole("button", { name: "Speichern" }),
        );
        expect(submitted(onSubmit)).toMatchObject({
          address: RESOLVED.address,
          site: { lat: 53.55108, lng: 9.993684 },
        });
      });

      it("puts it exactly at a coordinate without searching", async () => {
        const onLocate = vi.fn(async () => RESOLVED);
        renderEditing(onLocate);
        await userEvent.clear(screen.getByLabelText("Ort"));
        await userEvent.type(screen.getByLabelText("Ort"), "53.55108, 9.99368");

        await search();

        expect(onLocate).not.toHaveBeenCalled();
        expect(siteSelect()).toHaveValue("Einsatzstelle an die Koordinate");
      });

      it("goes back to the current Einsatzstelle when the Ort changes after an address search", async () => {
        renderEditing(async () => ({ hit: HIT }));
        await userEvent.clear(screen.getByLabelText("Ort"));
        await userEvent.type(screen.getByLabelText("Ort"), "Hauptstraße 23");
        await search();
        await screen.findByText("Gefunden: Hauptstraße 23, Hamburg");

        await userEvent.type(screen.getByLabelText("Ort"), "a");

        expect(siteSelect()).toHaveValue("UHSt 3");
      });
    });
  });

  describe("with a given position („Einsatz hier anlegen“)", () => {
    it("keeps the point when the Ort is replaced by a description", async () => {
      const onSubmit = vi.fn(async () => ({}));
      render(
        <IncidentForm
          siteOptions={SITES}
          initialPosition={{ lat: 53.551081, lng: 9.993684 }}
          submitLabel="Einsatz eröffnen"
          onSubmit={onSubmit}
          onCancel={() => {}}
        />,
      );
      await userEvent.type(screen.getByLabelText(/Bezeichnung/), "Läufer");
      await userEvent.clear(screen.getByLabelText("Ort"));
      await userEvent.type(
        screen.getByLabelText("Ort"),
        "Waldweg hinter der Schule",
      );

      expect(
        screen.getByRole("combobox", { name: "Einsatzstelle auf der Karte" }),
      ).toHaveValue("Neues Zeichen an der Koordinate");
      await userEvent.click(
        screen.getByRole("button", { name: "Einsatz eröffnen" }),
      );
      expect(submitted(onSubmit)).toMatchObject({
        address: "Waldweg hinter der Schule",
        site: { lat: 53.551081, lng: 9.993684 },
      });
    });

    it("starts with the position as Ort and new Einsatzstelle, asking nothing", async () => {
      const onLocate = vi.fn();
      const onSubmit = vi.fn(async () => ({}));
      render(
        <IncidentForm
          siteOptions={SITES}
          initialPosition={{ lat: 53.551081, lng: 9.993684 }}
          submitLabel="Einsatz eröffnen"
          onLocate={onLocate}
          onSubmit={onSubmit}
          onCancel={() => {}}
        />,
      );

      expect(screen.getByLabelText("Ort")).toHaveValue("53.55108, 9.99368");
      expect(
        screen.getByText("Koordinate erkannt: 53.55108, 9.99368"),
      ).toBeVisible();
      expect(
        screen.getByRole("combobox", { name: "Einsatzstelle auf der Karte" }),
      ).toHaveValue("Neues Zeichen an der Koordinate");
      await userEvent.type(screen.getByLabelText(/Bezeichnung/), "Läufer");
      await userEvent.click(
        screen.getByRole("button", { name: "Einsatz eröffnen" }),
      );

      expect(onLocate).not.toHaveBeenCalled();
      expect(submitted(onSubmit)).toMatchObject({
        address: "53.55108, 9.99368",
        site: { lat: 53.551081, lng: 9.993684 },
      });
    });
  });
});
