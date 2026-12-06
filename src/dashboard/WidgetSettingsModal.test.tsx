import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@/test/render";
import { dashboardData, incident, vehicle } from "./data.fixtures";
import { addWidget, type WidgetKind } from "./layout";
import { WidgetSettingsModal } from "./WidgetSettingsModal";

function open(kind: WidgetKind, data = dashboardData()) {
  const onSave = vi.fn();
  const onClose = vi.fn();
  render(
    <WidgetSettingsModal
      widget={addWidget([], kind)[0]}
      data={data}
      onSave={onSave}
      onClose={onClose}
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
});
