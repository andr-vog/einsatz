import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { fakeMapAdapterFactory } from "@/map/adapter.fixtures";
import { act, render, screen, waitFor, within } from "@/test/render";
import { dashboardData, incident, vehicle } from "./data.fixtures";
import { addWidget, type WidgetKind } from "./layout";
import { WidgetSettingsModal } from "./WidgetSettingsModal";

function open(
  kind: WidgetKind,
  data = dashboardData(),
  mapFactory?: ReturnType<typeof fakeMapAdapterFactory>["factory"],
) {
  const onSave = vi.fn();
  const onClose = vi.fn();
  render(
    <WidgetSettingsModal
      widget={addWidget([], kind)[0]}
      data={data}
      onSave={onSave}
      onClose={onClose}
      mapFactory={mapFactory}
    />,
  );
  return { onSave, onClose, dialog: screen.getByRole("dialog") };
}

describe("WidgetSettingsModal", () => {
  it("sets the filter of the Fahrzeuge from the values in use", async () => {
    const user = userEvent.setup();
    const { onSave, onClose, dialog } = open(
      "fahrzeuge",
      dashboardData({
        vehicles: [
          vehicle("A", { organizationalUnitName: "FF Remseck" }),
          vehicle("B", { organizationalUnitName: "OV Musterstadt" }),
        ],
      }),
    );
    expect(dialog).toHaveAccessibleName("Fahrzeuge einstellen");

    await user.click(within(dialog).getByText("Pool"));
    await user.click(within(dialog).getByLabelText("4 – Am Einsatzort"));
    await user.click(
      within(dialog).getByRole("combobox", { name: "Gliederung" }),
    );
    await user.click(await screen.findByRole("option", { name: "FF Remseck" }));
    await user.click(within(dialog).getByText("Groß"));
    await user.click(
      within(dialog).getByRole("button", { name: "Übernehmen" }),
    );

    expect(onSave).toHaveBeenCalledWith({
      show: "pool",
      states: [4],
      organizationalUnit: "FF Remseck",
      vehicleType: "",
      sort: "status",
      size: "gross",
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("sets hours and Abschnitt of the Einsätze", async () => {
    const user = userEvent.setup();
    const { onSave, dialog } = open(
      "einsaetze",
      dashboardData({ incidents: [incident(1, { sectionName: "Nord" })] }),
    );
    const hours = within(dialog).getByRole("textbox", {
      name: /letzten Stunden/,
    });
    await user.clear(hours);
    await user.type(hours, "3");
    await user.click(
      within(dialog).getByRole("combobox", { name: "Abschnitt" }),
    );
    await user.click(await screen.findByRole("option", { name: "Nord" }));
    await user.click(
      within(dialog).getByRole("button", { name: "Übernehmen" }),
    );

    expect(onSave).toHaveBeenCalledWith({ closedHours: 3, section: "Nord" });
  });

  it("sets count and kind of the ETB entries", async () => {
    const user = userEvent.setup();
    const { onSave, dialog } = open("etb");
    const count = within(dialog).getByRole("textbox", {
      name: "Anzahl Einträge",
    });
    await user.clear(count);
    await user.type(count, "5");
    await user.click(within(dialog).getByText("Funk"));
    await user.click(
      within(dialog).getByRole("button", { name: "Übernehmen" }),
    );
    expect(onSave).toHaveBeenCalledWith({ count: 5, show: "funk" });
  });

  it("switches the Stellen of the Stärke off", async () => {
    const user = userEvent.setup();
    const { onSave, dialog } = open("staerke");
    await user.click(within(dialog).getByLabelText(/Stellen zeigen/));
    await user.click(
      within(dialog).getByRole("button", { name: "Übernehmen" }),
    );
    expect(onSave).toHaveBeenCalledWith({ stations: false });
  });

  it("chooses states of the Statusübersicht", async () => {
    const user = userEvent.setup();
    const { onSave, dialog } = open("statusuebersicht");
    await user.click(within(dialog).getByLabelText("7 – Patient aufgenommen"));
    await user.click(
      within(dialog).getByLabelText("1 – Einsatzbereit über Funk"),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Übernehmen" }),
    );
    expect(onSave).toHaveBeenCalledWith({ states: [1, 7] });
  });

  it("says when a Baustein has nothing to set, and cancels without saving", async () => {
    const user = userEvent.setup();
    const { onSave, onClose, dialog } = open("uhr");
    expect(dialog).toHaveTextContent("keine Einstellungen");
    await user.click(within(dialog).getByRole("button", { name: "Abbrechen" }));
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("chooses the UHS and the Bereitstellungsraum", async () => {
    const user = userEvent.setup();
    const uhs = open("uhs");
    await user.click(within(uhs.dialog).getByRole("combobox", { name: "UHS" }));
    await user.click(await screen.findByRole("option", { name: "UHS 1" }));
    await user.click(
      within(uhs.dialog).getByRole("button", { name: "Übernehmen" }),
    );
    expect(uhs.onSave).toHaveBeenCalledWith({ station: "UHS 1" });
  });

  it("chooses the Bereitstellungsraum", async () => {
    const user = userEvent.setup();
    const { onSave, dialog } = open("bereitstellung");
    await user.click(
      within(dialog).getByRole("combobox", { name: "Bereitstellungsraum" }),
    );
    await user.click(await screen.findByRole("option", { name: "BR Süd" }));
    await user.click(
      within(dialog).getByRole("button", { name: "Übernehmen" }),
    );
    expect(onSave).toHaveBeenCalledWith({ room: "BR Süd" });
  });

  it("sets the font size of the Notiz", async () => {
    const user = userEvent.setup();
    const { onSave, dialog } = open("notiz");
    await user.click(within(dialog).getByText("Groß"));
    await user.click(
      within(dialog).getByRole("button", { name: "Übernehmen" }),
    );
    expect(onSave).toHaveBeenCalledWith({ size: "gross" });
  });

  it("fixes the view of the Lagekarte where the small map stands, without areas", async () => {
    const user = userEvent.setup();
    const fake = fakeMapAdapterFactory({ lat: 48.98, lng: 9.28, zoom: 14 });
    const { onSave, dialog } = open("lagekarte", dashboardData(), fake.factory);
    await user.click(within(dialog).getByText("Fester Ausschnitt"));
    await waitFor(() => expect(fake.captured.options).toBeDefined());
    expect(fake.captured.options?.initialView).toEqual({
      lat: 48.98,
      lng: 9.28,
      zoom: 14,
    });
    act(() =>
      fake.captured.options?.onViewChange?.({ lat: 49, lng: 9.3, zoom: 16 }),
    );
    await user.click(within(dialog).getByLabelText("Bereiche zeigen"));
    await user.click(
      within(dialog).getByRole("button", { name: "Übernehmen" }),
    );
    expect(onSave).toHaveBeenCalledWith({
      view: { lat: 49, lng: 9.3, zoom: 16 },
      areas: false,
      overlays: true,
    });
  });
});
