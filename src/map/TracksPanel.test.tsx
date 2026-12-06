import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { TracksPanel } from "./TracksPanel";

const TRACK = {
  mapSymbolId: "s1",
  traccarDeviceId: 7,
  label: "RK 83/1",
  color: "#1f77b4",
  points: [
    { lat: 48.9, lng: 9.2, at: new Date("2026-12-06T10:00:00Z") },
    { lat: 48.91, lng: 9.2, at: new Date("2026-12-06T10:05:00Z") },
  ],
};

function renderPanel(over: Partial<ComponentProps<typeof TracksPanel>> = {}) {
  const props = {
    shown: false,
    onToggle: vi.fn(),
    tracks: [],
    gpxUrl: null,
    ...over,
  };
  render(<TracksPanel {...props} />);
  return props;
}

describe("TracksPanel", () => {
  it("switches the Fahrzeugspuren on", async () => {
    const { onToggle } = renderPanel();

    await userEvent.click(
      screen.getByRole("switch", { name: "Spuren auf der Karte zeigen" }),
    );

    expect(onToggle).toHaveBeenCalledWith(true);
  });

  it("lists each shown Spur with its distance", () => {
    renderPanel({ shown: true, tracks: [TRACK] });

    expect(screen.getByText("RK 83/1")).toBeVisible();
    expect(screen.getByText("1,1 km")).toBeVisible();
  });

  it("says when there are no Spuren yet", () => {
    renderPanel({ shown: true });
    expect(screen.getByText(/Noch keine Spuren/)).toBeVisible();
  });

  it("offers the GPX download only with its address", () => {
    renderPanel();
    expect(screen.queryByRole("link")).toBeNull();

    renderPanel({ gpxUrl: "/rahmeneinsaetze/op-1/spuren/gpx" });
    expect(
      screen.getByRole("link", { name: "Alle Spuren als GPX herunterladen" }),
    ).toHaveAttribute("href", "/rahmeneinsaetze/op-1/spuren/gpx");
  });
});
