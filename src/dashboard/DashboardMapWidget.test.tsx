import { describe, expect, it, vi } from "vitest";
import type { MarkerSpec } from "@/map/adapter";
import { fakeMapAdapterFactory } from "@/map/adapter.fixtures";
import { render, waitFor } from "@/test/render";
import { MapWidget, mapViewOf } from "./DashboardMapWidget";
import type { DashboardData } from "./data";
import { dashboardData } from "./data.fixtures";
import { WIDGET_INFO } from "./layout";

describe("MapWidget", () => {
  const withMap = () => {
    const data = dashboardData();
    return {
      ...data,
      map: {
        ...data.map,
        symbols: [
          {
            id: "s-1",
            lat: 48.9,
            lng: 9.2,
            composition: {
              grundzeichen: "kraftfahrzeug-landgebunden",
              fachaufgabe: "rettungswesen",
              organisation: "hilfsorganisation",
            },
            positionSource: "manual",
            reportedAt: null,
            incident: {
              number: 3,
              title: "Läufer",
              callSigns: [],
              assigned: false,
              closed: false,
              ownsSite: true,
              single: false,
            },
          },
        ],
        areas: [
          {
            id: "a-1",
            geometry: {
              shape: "circle" as const,
              center: { lat: 48.9, lng: 9.2 },
              radius: 50,
            },
            color: "#f00",
            opacity: 0.3,
            label: "Sperrzone",
          },
        ],
      },
    } as DashboardData;
  };

  it("starts at the default view of the Rahmeneinsatz and opens an Einsatz from its pin", async () => {
    const fake = fakeMapAdapterFactory();
    const open = vi.fn();
    render(
      <MapWidget
        settings={WIDGET_INFO.lagekarte.defaults}
        data={withMap()}
        onOpenIncident={open}
        factory={fake.factory}
      />,
    );
    await waitFor(() => expect(fake.adapter.setMarker).toHaveBeenCalled());
    expect(fake.captured.options?.initialView).toEqual({
      lat: 48.98,
      lng: 9.28,
      zoom: 14,
    });
    expect(fake.adapter.setArea).toHaveBeenCalled();
    const spec = fake.adapter.setMarker.mock.calls[0][1] as MarkerSpec;
    expect(spec.draggable).toBe(false);
    spec.onClick?.();
    expect(open).toHaveBeenCalledWith(3);
  });

  it("uses a fixed view and leaves out the areas when set", async () => {
    const fake = fakeMapAdapterFactory();
    render(
      <MapWidget
        settings={{
          ...WIDGET_INFO.lagekarte.defaults,
          view: { lat: 1, lng: 2, zoom: 10 },
          areas: false,
        }}
        data={withMap()}
        onOpenIncident={vi.fn()}
        factory={fake.factory}
      />,
    );
    await waitFor(() => expect(fake.adapter.setMarker).toHaveBeenCalled());
    expect(fake.captured.options?.initialView).toEqual({
      lat: 1,
      lng: 2,
      zoom: 10,
    });
    expect(fake.adapter.setArea).not.toHaveBeenCalled();
  });
});

describe("mapViewOf", () => {
  it("prefers the fixed view, then the default of the Rahmeneinsatz, then that of the organisation", () => {
    const map = dashboardData().map;
    const settings = WIDGET_INFO.lagekarte.defaults;
    const fixed = { lat: 1, lng: 2, zoom: 3 };
    expect(mapViewOf({ ...settings, view: fixed }, map)).toEqual(fixed);
    expect(mapViewOf(settings, map)).toEqual(map.frameOperationDefaultView);
    expect(
      mapViewOf(settings, {
        ...map,
        frameOperationDefaultView: null,
        organizationDefaultView: fixed,
      }),
    ).toEqual(fixed);
  });
});
