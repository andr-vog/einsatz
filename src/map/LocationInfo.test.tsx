import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { LocationInfo } from "./LocationInfo";
import type { LocationServices } from "./location-services";

const HAMBURG = { lat: 53.55108, lng: 9.99368 };

const writeText = vi.fn();
const provideClipboard = () =>
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
const removeClipboard = () => {
  writeText.mockReset();
  delete (navigator as { clipboard?: unknown }).clipboard;
};

describe("LocationInfo", () => {
  beforeEach(removeClipboard);
  afterEach(removeClipboard);

  it("shows the point in Dezimalgrad, Grad/Minuten and MGRS", () => {
    render(<LocationInfo position={HAMBURG} />);
    expect(screen.getByText("53.55108, 9.99368")).toBeVisible();
    expect(screen.getByText("53° 33,065′ N, 9° 59,621′ O")).toBeVisible();
    expect(screen.getByText("32U NE 65833 34035")).toBeVisible();
  });

  it.each([
    ["Dezimalgrad", "53.55108, 9.99368"],
    ["Grad/Minuten", "53° 33,065′ N, 9° 59,621′ O"],
    ["MGRS", "32U NE 65833 34035"],
  ])("copies %s and confirms it", async (label, value) => {
    writeText.mockResolvedValue(undefined);
    provideClipboard();
    render(<LocationInfo position={HAMBURG} />);

    await userEvent.click(
      screen.getByRole("button", { name: `${label} kopieren` }),
    );

    expect(writeText).toHaveBeenCalledWith(value);
    expect(
      screen.getByRole("button", { name: `${label} kopieren` }),
    ).toHaveTextContent("kopiert");
  });

  it("says when copying is not possible, leaving the value to mark by hand", async () => {
    render(<LocationInfo position={HAMBURG} />);

    await userEvent.click(
      screen.getByRole("button", { name: "MGRS kopieren" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Kopieren nicht möglich – bitte von Hand markieren.",
    );
    expect(screen.getByText("32U NE 65833 34035")).toHaveStyle({
      userSelect: "all",
    });
  });

  it("starts afresh for the next point", async () => {
    const { rerender } = render(<LocationInfo position={HAMBURG} />);
    await userEvent.click(
      screen.getByRole("button", { name: "MGRS kopieren" }),
    );
    expect(await screen.findByRole("alert")).toBeVisible();

    rerender(<LocationInfo position={{ lat: 48.9, lng: 9.2 }} />);

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("has no MGRS beyond 84° N, and nothing to copy for it", () => {
    render(<LocationInfo position={{ lat: 85, lng: 10 }} />);
    expect(screen.getByText("nur von 80° S bis 84° N")).toBeVisible();
    expect(screen.queryByRole("button", { name: "MGRS kopieren" })).toBeNull();
  });

  it("asks no service, not even when copying", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      writeText.mockResolvedValue(undefined);
      provideClipboard();
      render(<LocationInfo position={HAMBURG} />);
      await userEvent.click(
        screen.getByRole("button", { name: "Dezimalgrad kopieren" }),
      );
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  describe("What3Words and Nächste Adresse", () => {
    const SQUARE = {
      words: "gefüllt.kleiner.nachmittag",
      nearestPlace: "Hamburg",
      lat: 53.55108,
      lng: 9.993684,
    };

    function services(over: Partial<LocationServices> = {}) {
      return {
        what3words: {
          wordsAt: vi.fn(async () => SQUARE),
          positionOf: vi.fn(async () => SQUARE),
        },
        nearestAddress: vi.fn(async () => ({
          label: "Plan, 20095 Hamburg",
          lat: 53.5511,
          lng: 9.9937,
        })),
        ...over,
      } satisfies LocationServices;
    }

    it("offers neither without services, as in an Ansichtslink", () => {
      render(<LocationInfo position={HAMBURG} />);
      expect(screen.queryByRole("button", { name: "What3Words" })).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Nächste Adresse" }),
      ).toBeNull();
    });

    it("asks no service until a button is pressed", () => {
      const given = services();
      render(<LocationInfo position={HAMBURG} services={given} />);
      expect(given.what3words?.wordsAt).not.toHaveBeenCalled();
      expect(given.nearestAddress).not.toHaveBeenCalled();
    });

    it("shows the three words on request, to copy with ///", async () => {
      writeText.mockResolvedValue(undefined);
      provideClipboard();
      const given = services();
      render(<LocationInfo position={HAMBURG} services={given} />);

      await userEvent.click(screen.getByRole("button", { name: "What3Words" }));

      expect(given.what3words?.wordsAt).toHaveBeenCalledWith(HAMBURG);
      expect(
        await screen.findByText("///gefüllt.kleiner.nachmittag"),
      ).toBeVisible();
      expect(screen.getByText("nahe Hamburg")).toBeVisible();
      expect(screen.queryByRole("button", { name: "What3Words" })).toBeNull();
      await userEvent.click(
        screen.getByRole("button", { name: "What3Words kopieren" }),
      );
      expect(writeText).toHaveBeenCalledWith("///gefüllt.kleiner.nachmittag");
    });

    it("shows the hint when What3Words fails, and lets ask again", async () => {
      const given = services({
        what3words: {
          wordsAt: vi.fn(async () => ({
            error: "What3Words ist gerade nicht erreichbar.",
          })),
          positionOf: vi.fn(),
        },
      });
      render(<LocationInfo position={HAMBURG} services={given} />);

      await userEvent.click(screen.getByRole("button", { name: "What3Words" }));

      expect(
        await screen.findByText("What3Words ist gerade nicht erreichbar."),
      ).toBeVisible();
      expect(screen.getByRole("button", { name: "What3Words" })).toBeEnabled();
    });

    it("shows a hint when the request itself fails", async () => {
      const given = services({
        nearestAddress: vi.fn(async () => {
          throw new TypeError("Failed to fetch");
        }),
      });
      render(<LocationInfo position={HAMBURG} services={given} />);
      await userEvent.click(
        screen.getByRole("button", { name: "Nächste Adresse" }),
      );
      expect(
        await screen.findByText(
          "Keine Verbindung zum Server, bitte noch einmal.",
        ),
      ).toBeVisible();
      expect(
        screen.getByRole("button", { name: "Nächste Adresse" }),
      ).toBeEnabled();
    });

    it("says that What3Words is not set up, with its button disabled", () => {
      const given = services({ what3words: null });
      render(<LocationInfo position={HAMBURG} services={given} />);
      expect(screen.getByRole("button", { name: "What3Words" })).toBeDisabled();
      expect(
        screen.getByText("What3Words ist nicht eingerichtet."),
      ).toBeVisible();
      expect(
        screen.getByRole("button", { name: "Nächste Adresse" }),
      ).toBeEnabled();
    });

    it("shows the nearest address on request, to copy", async () => {
      const given = services();
      render(<LocationInfo position={HAMBURG} services={given} />);

      await userEvent.click(
        screen.getByRole("button", { name: "Nächste Adresse" }),
      );

      expect(given.nearestAddress).toHaveBeenCalledWith(HAMBURG);
      expect(await screen.findByText("Plan, 20095 Hamburg")).toBeVisible();
      expect(
        screen.getByRole("button", { name: "Nächste Adresse kopieren" }),
      ).toBeVisible();
    });

    it("shows when there is no address nearby", async () => {
      const given = services({
        nearestAddress: vi.fn(async () => ({
          error: "Keine Adresse im Umkreis von 100 m.",
        })),
      });
      render(<LocationInfo position={HAMBURG} services={given} />);
      await userEvent.click(
        screen.getByRole("button", { name: "Nächste Adresse" }),
      );
      expect(
        await screen.findByText("Keine Adresse im Umkreis von 100 m."),
      ).toBeVisible();
    });

    it("starts afresh for the next point", async () => {
      const given = services();
      const { rerender } = render(
        <LocationInfo position={HAMBURG} services={given} />,
      );
      await userEvent.click(screen.getByRole("button", { name: "What3Words" }));
      await screen.findByText("///gefüllt.kleiner.nachmittag");

      rerender(
        <LocationInfo position={{ lat: 48.9, lng: 9.2 }} services={given} />,
      );

      expect(screen.queryByText("///gefüllt.kleiner.nachmittag")).toBeNull();
      expect(screen.getByRole("button", { name: "What3Words" })).toBeVisible();
    });
  });

  describe("Einsatz hier anlegen", () => {
    it("starts a new Einsatz at the point", async () => {
      const onCreateIncident = vi.fn();
      render(
        <LocationInfo position={HAMBURG} onCreateIncident={onCreateIncident} />,
      );
      await userEvent.click(
        screen.getByRole("button", { name: "Einsatz hier anlegen" }),
      );
      expect(onCreateIncident).toHaveBeenCalledWith(HAMBURG);
    });

    it("keeps its clicks from the map below, even when it closes on them", async () => {
      const mapClicks = vi.fn();
      const map = document.createElement("div");
      map.addEventListener("click", mapClicks);
      document.body.appendChild(map);
      const content = map.appendChild(document.createElement("div"));
      try {
        render(
          <LocationInfo position={HAMBURG} onCreateIncident={vi.fn()} />,
          { container: content },
        );
        await userEvent.click(
          screen.getByRole("button", { name: "Einsatz hier anlegen" }),
        );
        await userEvent.click(screen.getByText("Dezimalgrad"));
        expect(mapClicks).not.toHaveBeenCalled();
      } finally {
        map.remove();
      }
    });

    it("is not offered without it, as in an Ansichtslink", () => {
      render(<LocationInfo position={HAMBURG} />);
      expect(
        screen.queryByRole("button", { name: "Einsatz hier anlegen" }),
      ).toBeNull();
    });
  });
});
