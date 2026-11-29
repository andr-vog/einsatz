import { describe, expect, it } from "vitest";
import { chooseInitialView, FALLBACK_VIEW, type MapView } from "./view";

const local: MapView = { lat: 1, lng: 2, zoom: 12 };
const frame: MapView = { lat: 3, lng: 4, zoom: 10 };
const organization: MapView = { lat: 5, lng: 6, zoom: 11 };

describe("chooseInitialView", () => {
  it("prefers the local last view over every Standardausschnitt", () => {
    expect(chooseInitialView(local, frame, organization)).toEqual(local);
  });

  it("falls back to the Rahmeneinsatz's Standardausschnitt when there is no local view", () => {
    expect(chooseInitialView(null, frame, organization)).toEqual(frame);
  });

  it("falls back to the organisation's Standardausschnitt when the Rahmeneinsatz has none", () => {
    expect(chooseInitialView(null, null, organization)).toEqual(organization);
  });

  it("falls back to the fixed fallback when none exists", () => {
    expect(chooseInitialView(null, null, null)).toEqual(FALLBACK_VIEW);
  });
});

describe("FALLBACK_VIEW", () => {
  it("shows the area around Steinheim an der Murr and Großbottwar", () => {
    expect(FALLBACK_VIEW).toEqual({ lat: 48.984, lng: 9.288, zoom: 12 });
  });
});
