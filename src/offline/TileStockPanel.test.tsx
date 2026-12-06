import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";

const stock = vi.hoisted(() => ({
  storeTiles: vi.fn(),
  stockedTileCount: vi.fn(async () => 0),
  clearTileStock: vi.fn(async () => {}),
}));
vi.mock("./tile-stock", async (original) => ({
  ...(await original<object>()),
  ...stock,
}));

import { TileStockPanel } from "./TileStockPanel";

// Rund 1 × 1 km: wenige hundert Kacheln.
const SMALL = { lat: 48.97, lng: 9.28, widthM: 1000, heightM: 1000 };
// Rund 40 × 40 km: weit über der Tagesgrenze.
const LARGE = { lat: 48.97, lng: 9.28, widthM: 40_000, heightM: 40_000 };

beforeEach(() => vi.stubGlobal("caches", {}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const saveButton = () =>
  screen.getByRole("button", { name: "Ausschnitt offline speichern" });

describe("TileStockPanel", () => {
  it("names the number of tiles first and loads them on request", async () => {
    stock.storeTiles.mockResolvedValue({
      outcome: "fertig",
      stored: 300,
      failed: 0,
    });
    render(<TileStockPanel getViewExtent={() => SMALL} />);

    await userEvent.click(saveButton());
    expect(stock.storeTiles).not.toHaveBeenCalled();
    expect(screen.getByText(/Kacheln laden\?/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Laden" }));

    expect(
      await screen.findByText("Fertig: 300 Kacheln neu gespeichert."),
    ).toBeInTheDocument();
    const [urls] = stock.storeTiles.mock.calls[0];
    expect(urls.every((u: string) => u.startsWith("/kacheln/basemap/"))).toBe(
      true,
    );
  });

  it("refuses a view larger than the daily limit", async () => {
    render(<TileStockPanel getViewExtent={() => LARGE} />);

    await userEvent.click(saveButton());

    expect(screen.getByText(/Bitte näher heranzoomen/)).toBeInTheDocument();
    expect(stock.storeTiles).not.toHaveBeenCalled();
  });

  it("loads the chosen map styles", async () => {
    stock.storeTiles.mockResolvedValue({ outcome: "tagesgrenze", stored: 5 });
    render(<TileStockPanel getViewExtent={() => SMALL} />);

    await userEvent.click(screen.getByRole("checkbox", { name: "Karte" }));
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Luftbild (BW)" }),
    );
    await userEvent.click(saveButton());
    await userEvent.click(screen.getByRole("button", { name: "Laden" }));

    expect(await screen.findByText(/Tagesgrenze/)).toBeInTheDocument();
    const [urls] = stock.storeTiles.mock.calls[0];
    expect(urls.some((u: string) => u.startsWith("/kacheln/luftbild/"))).toBe(
      true,
    );
    expect(urls.some((u: string) => u.startsWith("/kacheln/basemap/"))).toBe(
      false,
    );
  });

  it("shows and clears what is stocked on the device", async () => {
    stock.stockedTileCount.mockResolvedValue(1234);
    render(<TileStockPanel getViewExtent={() => SMALL} />);

    expect(
      await screen.findByText("Auf diesem Gerät: 1.234 Kacheln"),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Löschen" }));

    expect(stock.clearTileStock).toHaveBeenCalled();
  });

  it("shows nothing where the browser cannot store tiles", () => {
    vi.unstubAllGlobals();
    const { container } = render(
      <TileStockPanel getViewExtent={() => SMALL} />,
    );

    expect(container.textContent).not.toContain("Offline-Karte");
  });
});
