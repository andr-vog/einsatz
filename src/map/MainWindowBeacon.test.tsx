import { render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  frameOperationOfPath,
  isMainWindowPage,
  MainWindowBeacon,
} from "./MainWindowBeacon";
import { CHANNEL_NAME, openWindowLink } from "./window-link";

const path = vi.hoisted(() => ({ current: "/rahmeneinsaetze" }));
vi.mock("next/navigation", () => ({ usePathname: () => path.current }));

afterEach(() => {
  path.current = "/rahmeneinsaetze";
});

const OP = "7c361d59-93a9-47b1-82a0-6dd021e1bb3a";

function mapWindow() {
  return openWindowLink({
    role: "map",
    frameOperationId: OP,
    channel: new BroadcastChannel(CHANNEL_NAME),
  });
}

describe("MainWindowBeacon", () => {
  it("keeps a map window company while the main window shows the overview", async () => {
    const { unmount } = render(<MainWindowBeacon />);
    const map = mapWindow();

    await waitFor(() =>
      expect(map.peer()).toEqual({ open: true, frameOperationId: "" }),
    );
    unmount();
    map.close();
  });

  it("names the Rahmeneinsatz of the page", async () => {
    path.current = `/rahmeneinsaetze/${OP}`;
    const { unmount } = render(<MainWindowBeacon />);
    const map = mapWindow();

    await waitFor(() =>
      expect(map.peer()).toEqual({ open: true, frameOperationId: OP }),
    );
    unmount();
    map.close();
  });

  it("is silent in the map window itself", async () => {
    path.current = `/rahmeneinsaetze/${OP}/karte`;
    const { unmount } = render(<MainWindowBeacon />);
    const map = mapWindow();
    await new Promise((r) => setTimeout(r, 20));

    expect(map.peer().open).toBe(false);
    unmount();
    map.close();
  });
});

describe("isMainWindowPage", () => {
  it.each([
    ["/", true],
    ["/rahmeneinsaetze", true],
    [`/rahmeneinsaetze/${OP}`, true],
    ["/admin/stammdaten", true],
    ["/karte", false],
    [`/rahmeneinsaetze/${OP}/karte`, false],
    ["/view/abc", false],
    ["/dashboard", false],
    [`/rahmeneinsaetze/${OP}/dashboard`, false],
    ["/dashboards", true],
  ])("%s → %s", (pathname, expected) => {
    expect(isMainWindowPage(pathname)).toBe(expected);
  });
});

describe("frameOperationOfPath", () => {
  it("finds the Rahmeneinsatz of a page, else none", () => {
    expect(frameOperationOfPath(`/rahmeneinsaetze/${OP}`)).toBe(OP);
    expect(frameOperationOfPath(`/rahmeneinsaetze/${OP}/archiv`)).toBe(OP);
    expect(frameOperationOfPath("/rahmeneinsaetze")).toBe("");
    expect(frameOperationOfPath("/rahmeneinsaetze/kaputt")).toBe("");
  });
});
