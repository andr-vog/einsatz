import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { MainViewBar } from "./MainViewBar";

describe("MainViewBar", () => {
  it("marks the active view and reports a selection", async () => {
    const onSelect = vi.fn();
    render(
      <MainViewBar activeView="etb" onSelect={onSelect} newEtbEntries={0} />,
    );

    expect(screen.getByRole("button", { name: "ETB" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      screen.getByRole("button", { name: "Lagekarte" }),
    ).not.toHaveAttribute("aria-current");

    await userEvent.click(screen.getByRole("button", { name: "Lagekarte" }));
    expect(onSelect).toHaveBeenCalledWith("map");
  });

  it("offers „Fahrzeuge“ as the fourth view, after Stärke", async () => {
    const onSelect = vi.fn();
    render(
      <MainViewBar activeView="map" onSelect={onSelect} newEtbEntries={0} />,
    );
    expect(screen.getAllByRole("button").at(3)).toHaveTextContent("Fahrzeuge");
    await userEvent.click(screen.getByRole("button", { name: "Fahrzeuge" }));
    expect(onSelect).toHaveBeenCalledWith("vehicles");
  });

  it("offers „Einsätze“ as the fifth view, after Fahrzeuge", async () => {
    const onSelect = vi.fn();
    render(
      <MainViewBar activeView="map" onSelect={onSelect} newEtbEntries={0} />,
    );
    expect(screen.getAllByRole("button").at(-1)).toHaveTextContent("Einsätze");
    await userEvent.click(screen.getByRole("button", { name: "Einsätze" }));
    expect(onSelect).toHaveBeenCalledWith("incidents");
  });

  it("offers „Stärke“ as the third view, after Lagekarte and ETB", async () => {
    const onSelect = vi.fn();
    render(
      <MainViewBar activeView="map" onSelect={onSelect} newEtbEntries={0} />,
    );

    expect(
      screen
        .getAllByRole("button")
        .slice(0, 3)
        .map((b) => b.textContent),
    ).toEqual(["Lagekarte", "ETB", "Stärke"]);

    await userEvent.click(screen.getByRole("button", { name: "Stärke" }));
    expect(onSelect).toHaveBeenCalledWith("strength");
  });

  it("shows the number of new ETB entries on the ETB item", () => {
    render(
      <MainViewBar activeView="map" onSelect={vi.fn()} newEtbEntries={3} />,
    );
    expect(
      screen.getByRole("button", { name: "ETB 3 neue Einträge" }),
    ).toHaveTextContent(/^3ETB$/);
    expect(
      screen.getByRole("button", { name: "Lagekarte" }),
    ).toBeInTheDocument();
  });

  it("names a single new ETB entry in the singular", () => {
    render(
      <MainViewBar activeView="map" onSelect={vi.fn()} newEtbEntries={1} />,
    );
    expect(
      screen.getByRole("button", { name: "ETB 1 neuer Eintrag" }),
    ).toBeInTheDocument();
  });

  it("shows no count without new ETB entries", () => {
    render(
      <MainViewBar activeView="map" onSelect={vi.fn()} newEtbEntries={0} />,
    );
    expect(screen.getByRole("button", { name: "ETB" })).not.toHaveTextContent(
      "0",
    );
  });

  it("leaves out „Einsätze“ in an Einzeleinsatz", () => {
    render(
      <MainViewBar
        activeView="map"
        onSelect={vi.fn()}
        newEtbEntries={0}
        withoutIncidents
      />,
    );
    expect(screen.queryByRole("button", { name: "Einsätze" })).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(4);
  });

  it("offers only the given views, as the tabs of the grid do", () => {
    render(
      <MainViewBar
        activeView="etb"
        onSelect={vi.fn()}
        newEtbEntries={0}
        views={["etb", "strength"]}
      />,
    );
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "ETB",
      "Stärke",
    ]);
  });

  it("offers Bereitstellung only where asked for", () => {
    const { rerender } = render(
      <MainViewBar activeView="etb" onSelect={vi.fn()} newEtbEntries={0} />,
    );
    expect(screen.queryByRole("button", { name: "Bereitstellung" })).toBeNull();

    rerender(
      <MainViewBar
        activeView="etb"
        onSelect={vi.fn()}
        newEtbEntries={0}
        views={["etb", "strength", "staging"]}
      />,
    );
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "ETB",
      "Stärke",
      "Bereitstellung",
    ]);
  });
});
