import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { fakeMapAdapterFactory } from "@/map/adapter.fixtures";
import { FALLBACK_VIEW, type MapView } from "@/map/view";
import { render, screen, waitFor } from "@/test/render";
import {
  DefaultViewPanel,
  type DefaultViewPanelProps,
} from "./DefaultViewPanel";

const SHOWN: MapView = { lat: 49.0123456, lng: 9.3456789, zoom: 14 };

function renderPanel(over: Partial<DefaultViewPanelProps> = {}) {
  const fake = fakeMapAdapterFactory(SHOWN);
  const props: DefaultViewPanelProps = {
    defaultView: null,
    tileUrl: "https://tiles.example/{z}/{x}/{y}.png",
    attribution: "© OpenStreetMap",
    onSave: vi.fn(async () => ({})),
    factory: fake.factory,
    ...over,
  };
  const { unmount } = render(<DefaultViewPanel {...props} />);
  const ready = () =>
    waitFor(() => expect(fake.captured.options).toBeDefined());
  return { ...fake, props, ready, unmount };
}

const takeOver = () =>
  userEvent.click(
    screen.getByRole("button", { name: "Aktuellen Ausschnitt übernehmen" }),
  );

describe("DefaultViewPanel", () => {
  it("shows the map at the Standardausschnitt set", async () => {
    const view = { lat: 48.9, lng: 9.2, zoom: 13 };
    const { captured, ready } = renderPanel({ defaultView: view });
    await ready();
    expect(captured.options?.initialView).toEqual(view);
    expect(captured.options?.tileUrl).toBe(
      "https://tiles.example/{z}/{x}/{y}.png",
    );
    expect(screen.getByText(/48\.90000, 9\.20000, Zoom 13/)).toBeVisible();
  });

  it("shows the map at the fallback while none is set, and says so", async () => {
    const { captured, ready } = renderPanel();
    await ready();
    expect(captured.options?.initialView).toEqual(FALLBACK_VIEW);
    expect(screen.getByText(/Nicht gesetzt/)).toBeVisible();
  });

  it("takes over the view the map shows", async () => {
    const { props, ready } = renderPanel();
    await ready();
    await takeOver();
    expect(props.onSave).toHaveBeenCalledWith(SHOWN);
    expect(
      await screen.findByText(/49\.01235, 9\.34568, Zoom 14/),
    ).toBeVisible();
  });

  it("shows why taking it over failed and keeps the old one", async () => {
    const { ready } = renderPanel({
      onSave: vi.fn(async () => ({ error: "Ungültige Zoomstufe." })),
    });
    await ready();
    await takeOver();
    expect(await screen.findByText("Ungültige Zoomstufe.")).toBeVisible();
    expect(screen.getByText(/Nicht gesetzt/)).toBeVisible();
  });

  it("removes the map when it goes away", async () => {
    const { adapter, ready, unmount } = renderPanel();
    await ready();
    unmount();
    expect(adapter.destroy).toHaveBeenCalled();
  });
});
