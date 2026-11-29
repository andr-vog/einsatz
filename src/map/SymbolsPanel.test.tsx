import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { berlinTimeOfDay } from "@/strength/strength";
import { render, screen, within } from "@/test/render";
import { toPlacedSymbols } from "./placed-symbols";
import { QUICK_SELECT } from "./quick-select";
import { SymbolsPanel } from "./SymbolsPanel";
import { sitePinDataUrl } from "./site-pin";
import { aSymbol } from "./symbol.fixtures";

const PUMP = aSymbol({
  composition: {
    grundzeichen: "taktische-formation",
    organisation: "hilfsorganisation",
    text: "Rotkreuz 83/1",
  },
});

function renderPanel(over: Partial<ComponentProps<typeof SymbolsPanel>> = {}) {
  const symbols = over.symbols ?? [];
  const props = {
    symbols,
    placed: toPlacedSymbols(symbols, Date.now()),
    armedQuickId: null,
    onArmQuick: vi.fn(),
    onOpenAdvanced: vi.fn(),
    onJump: vi.fn(),
    onEdit: vi.fn(),
    onCopy: vi.fn(),
    ...over,
  };
  render(<SymbolsPanel {...props} />);
  return props;
}

describe("SymbolsPanel", () => {
  it("shows an empty hint when no Kartenzeichen are placed", () => {
    renderPanel();
    expect(
      screen.getByText(
        "Noch keine Kartenzeichen. Zeichen wählen und auf die Karte tippen.",
      ),
    ).toBeInTheDocument();
  });

  it("arms a Schnellauswahl symbol and opens Erweitert", async () => {
    const { onArmQuick, onOpenAdvanced } = renderPanel();
    const [first] = QUICK_SELECT;

    await userEvent.click(screen.getByRole("button", { name: first.label }));
    expect(onArmQuick).toHaveBeenCalledWith(first.id);
    await userEvent.click(screen.getByText("Erweitert …"));
    expect(onOpenAdvanced).toHaveBeenCalled();
  });

  it("marks the armed Schnellauswahl symbol", () => {
    const [first, second] = QUICK_SELECT;
    renderPanel({ armedQuickId: second.id });
    expect(screen.getByRole("button", { name: second.label })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: first.label })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("badges a fresh Traccar symbol as live, a stale one as veraltet and a manual one not at all", () => {
    const comp = {
      grundzeichen: "ortsfeste-stelle" as const,
      organisation: "hilfsorganisation" as const,
    };
    renderPanel({
      symbols: [
        aSymbol({
          id: "fresh",
          lat: 1,
          lng: 2,
          composition: comp,
          positionSource: "traccar",
          reportedAt: new Date(Date.now() - 10 * 1000),
        }),
        aSymbol({
          id: "stale",
          lat: 3,
          lng: 4,
          composition: { ...comp, text: "THW 1" },
          positionSource: "traccar",
          reportedAt: new Date(Date.now() - 4 * 60 * 1000),
        }),
        PUMP,
      ],
    });
    const row = (name: string) =>
      screen.getByText(name).closest("button") as HTMLElement;

    expect(row("Ohne Bezeichnung")).toHaveTextContent("live");
    expect(row("THW 1")).toHaveTextContent("veraltet");
    expect(row("THW 1")).not.toHaveTextContent("live");
    expect(row("Rotkreuz 83/1")).toHaveTextContent(/^Rotkreuz 83\/1$/);
  });

  it("puts the Live-Punkt before the Funkrufname of a labelled Kartenzeichen", () => {
    renderPanel({
      symbols: [
        aSymbol({
          id: "stale",
          composition: { text: "THW 1" },
          positionSource: "traccar",
          reportedAt: new Date(Date.now() - 4 * 60 * 1000),
        }),
        aSymbol({ id: "plain", composition: {} }),
      ],
    });
    const row = (name: string) =>
      screen.getByText(name).closest("button") as HTMLElement;
    expect(
      within(row("THW 1")).getByRole("img", { name: "Position veraltet" }),
    ).toBeVisible();
    expect(
      within(row("Ohne Bezeichnung")).queryByRole("img", {
        name: /Position|Ortung/,
      }),
    ).toBeNull();
  });

  it("marks a Kartenzeichen without tactical sign in its row", () => {
    renderPanel({ symbols: [aSymbol({ composition: { text: "Zugtrupp" } })] });
    const row = screen.getByText("Zugtrupp").closest("button") as HTMLElement;
    expect(
      within(row).getByLabelText("Ohne taktisches Zeichen"),
    ).toBeInTheDocument();
  });

  it("badges a stale Traccar symbol with the time of its last fix", () => {
    const comp = {
      grundzeichen: "kraftfahrzeug-landgebunden" as const,
      organisation: "hilfsorganisation" as const,
    };
    const lastFix = new Date(Date.now() - 10 * 60 * 1000);
    renderPanel({
      symbols: [
        aSymbol({
          id: "fresh",
          lat: 1,
          lng: 2,
          composition: { ...comp, text: "RTW 1" },
          positionSource: "traccar",
          reportedAt: new Date(Date.now() - 10 * 1000),
        }),
        aSymbol({
          id: "stale",
          lat: 3,
          lng: 4,
          composition: { ...comp, text: "RTW 2" },
          positionSource: "traccar",
          reportedAt: lastFix,
        }),
      ],
    });
    const row = (name: string) =>
      screen.getByText(name).closest("button") as HTMLElement;

    expect(row("RTW 1")).toHaveTextContent("live");
    expect(row("RTW 2")).toHaveTextContent(
      `veraltet · ${berlinTimeOfDay(lastFix)}`,
    );
  });

  it("shows the icon of the marker in the row", () => {
    const { placed } = renderPanel({ symbols: [PUMP] });
    const row = screen.getByText("Rotkreuz 83/1").closest("button");
    expect(row?.querySelector("img")).toHaveAttribute("src", placed[0].iconUrl);
  });

  it("jumps to a Kartenzeichen from its row and edits it from the pencil", async () => {
    const { onJump, onEdit } = renderPanel({ symbols: [PUMP] });

    await userEvent.click(screen.getByText("Rotkreuz 83/1"));
    expect(onJump).toHaveBeenCalledWith(53.5, 9.9);
    expect(onEdit).not.toHaveBeenCalled();

    await userEvent.click(screen.getByLabelText("Rotkreuz 83/1 bearbeiten"));
    expect(onEdit).toHaveBeenCalledWith("s1");
  });

  it("copies a Kartenzeichen's composition from its row, also one without Bezeichnung", async () => {
    const unnamed = aSymbol({
      id: "s2",
      composition: {
        grundzeichen: "ortsfeste-stelle",
        organisation: "feuerwehr",
      },
    });
    const { onCopy } = renderPanel({ symbols: [PUMP, unnamed] });

    await userEvent.click(
      screen.getByRole("button", { name: "Rotkreuz 83/1 kopieren" }),
    );
    expect(onCopy).toHaveBeenLastCalledWith(PUMP.composition);
    await userEvent.click(
      screen.getByRole("button", { name: "Ohne Bezeichnung kopieren" }),
    );
    expect(onCopy).toHaveBeenLastCalledWith(unnamed.composition);
  });

  describe("own Einsatzstellen", () => {
    const site = (
      id: string,
      number: number,
      over: { assigned?: boolean; closed?: boolean } = {},
    ) =>
      aSymbol({
        id,
        composition: { grundzeichen: "anlass", text: `E ${number}` },
        incident: {
          number,
          title: "Verletzter Läufer",
          callSigns: over.assigned ? ["RK 83/1"] : [],
          assigned: over.assigned ?? false,
          closed: over.closed ?? false,
          ownsSite: true,
        },
      });
    const row = (name: string) =>
      screen.getByText(name).closest("button") as HTMLElement;

    it("lists a pin with its Einsatz, its state and the pin as icon", () => {
      renderPanel({
        symbols: [
          site("a", 1),
          site("b", 2, { assigned: true }),
          site("c", 3, { closed: true }),
        ],
      });
      expect(row("E 1 Verletzter Läufer")).toHaveTextContent("unerledigt");
      expect(row("E 2 Verletzter Läufer")).toHaveTextContent("laufend");
      expect(row("E 3 Verletzter Läufer")).toHaveTextContent("abgeschlossen");
      expect(row("E 3 Verletzter Läufer")).not.toHaveTextContent("veraltet");
      expect(
        row("E 1 Verletzter Läufer").querySelector("img")?.getAttribute("src"),
      ).toBe(sitePinDataUrl("unerledigt"));
    });

    it("offers no copy of a pin, it belongs to its Einsatz", () => {
      renderPanel({ symbols: [site("a", 1)] });
      expect(
        screen.getByRole("button", {
          name: "E 1 Verletzter Läufer bearbeiten",
        }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /kopieren$/ })).toBeNull();
    });

    it("explains the pin colours in a legend, only when there are pins", () => {
      renderPanel({ symbols: [PUMP] });
      expect(
        screen.queryByRole("list", { name: "Legende Einsatzstellen" }),
      ).toBeNull();

      renderPanel({ symbols: [site("a", 1)] });
      const legend = screen.getByRole("list", {
        name: "Legende Einsatzstellen",
      });
      expect(
        within(legend)
          .getAllByRole("listitem")
          .map((i) => i.textContent),
      ).toEqual(["unerledigt", "laufend", "abgeschlossen"]);
    });
  });
});
