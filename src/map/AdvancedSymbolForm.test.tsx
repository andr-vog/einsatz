import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@/test/render";
import { AdvancedSymbolForm } from "./AdvancedSymbolForm";
import {
  MAX_COMPOSITION_FIELD_LENGTH,
  MAX_KURZBEZEICHNUNG_LENGTH,
} from "./composition";

describe("AdvancedSymbolForm", () => {
  it("submits sensible defaults (Hilfsorganisation, Taktische Formation)", async () => {
    const onSubmit = vi.fn();
    render(<AdvancedSymbolForm submitLabel="Platzieren" onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole("button", { name: "Platzieren" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        organisation: "hilfsorganisation",
        grundzeichen: "taktische-formation",
      }),
    );
  });

  it("includes the entered Bezeichnung as the composition text", async () => {
    const onSubmit = vi.fn();
    render(<AdvancedSymbolForm submitLabel="Platzieren" onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText("Bezeichnung"), {
      target: { value: "Rotkreuz 83/1" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Platzieren" }));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ text: "Rotkreuz 83/1" });
  });

  it("renders a control for every DV-102 axis plus the Bezeichnung", () => {
    render(<AdvancedSymbolForm submitLabel="Platzieren" onSubmit={vi.fn()} />);
    for (const axis of [
      "Organisation",
      "Grundzeichen",
      "Fachaufgabe",
      "Größenordnung",
      "Verwaltungsstufe",
      "Funktion",
      "Symbol",
    ]) {
      expect(screen.getByRole("combobox", { name: axis })).toBeInTheDocument();
    }
    expect(
      screen.getByRole("textbox", { name: "Bezeichnung" }),
    ).toBeInTheDocument();
  });

  it("mounts no option lists while every dropdown is closed", () => {
    render(<AdvancedSymbolForm submitLabel="Platzieren" onSubmit={vi.fn()} />);
    expect(screen.queryAllByRole("option", { hidden: true })).toHaveLength(0);
  });

  it("prefills from an initial composition when editing", async () => {
    const onSubmit = vi.fn();
    const initial = {
      grundzeichen: "ortsfeste-stelle",
      organisation: "feuerwehr",
      fachaufgabe: "brandbekaempfung",
      einheit: "zug",
      verwaltungsstufe: "kreis",
      funktion: "fuehrungskraft",
      symbol: "fahrzeug",
      text: "FW 1",
    };
    render(
      <AdvancedSymbolForm
        submitLabel="Speichern"
        initial={initial}
        onSubmit={onSubmit}
      />,
    );
    expect(screen.getByLabelText("Bezeichnung")).toHaveValue("FW 1");
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
    expect(onSubmit.mock.calls[0][0]).toMatchObject(initial);
  });

  it("does not inject defaults when editing a composition that omits them", async () => {
    const onSubmit = vi.fn();
    render(
      <AdvancedSymbolForm
        submitLabel="Speichern"
        initial={{ grundzeichen: "gefahr" }}
        onSubmit={onSubmit}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
    expect(onSubmit.mock.calls[0][0].organisation).toBeUndefined();
  });

  it("disables the submit button while busy", () => {
    render(
      <AdvancedSymbolForm submitLabel="Speichern" busy onSubmit={vi.fn()} />,
    );
    expect(screen.getByRole("button", { name: "Speichern" })).toBeDisabled();
  });

  it("caps the Bezeichnung at the composition field length limit", () => {
    render(<AdvancedSymbolForm submitLabel="Platzieren" onSubmit={vi.fn()} />);
    expect(
      screen.getByRole("textbox", { name: "Bezeichnung" }),
    ).toHaveAttribute("maxlength", String(MAX_COMPOSITION_FIELD_LENGTH));
  });

  it("shows a live preview of the composed symbol", () => {
    render(<AdvancedSymbolForm submitLabel="Platzieren" onSubmit={vi.fn()} />);
    const preview = screen.getByAltText("Vorschau");
    expect(preview).toHaveAttribute(
      "src",
      expect.stringMatching(/^data:image\/svg/),
    );
  });

  it("submits the Kurzbezeichnung and Organisationsname for inside the sign", async () => {
    const onSubmit = vi.fn();
    render(<AdvancedSymbolForm submitLabel="Platzieren" onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText("Kurzbezeichnung im Zeichen"), {
      target: { value: "RTW" },
    });
    fireEvent.change(screen.getByLabelText("Organisationsname"), {
      target: { value: "DRK" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Platzieren" }));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      kurzbezeichnung: "RTW",
      organisationsname: "DRK",
    });
  });

  it("keeps the Kurzbezeichnung short enough to stay legible", () => {
    render(<AdvancedSymbolForm submitLabel="Platzieren" onSubmit={vi.fn()} />);
    expect(
      screen.getByRole("textbox", { name: "Kurzbezeichnung im Zeichen" }),
    ).toHaveAttribute("maxlength", String(MAX_KURZBEZEICHNUNG_LENGTH));
  });

  it("updates the preview when the Kurzbezeichnung changes", () => {
    render(<AdvancedSymbolForm submitLabel="Platzieren" onSubmit={vi.fn()} />);
    const before = screen.getByAltText("Vorschau").getAttribute("src");
    fireEvent.change(screen.getByLabelText("Kurzbezeichnung im Zeichen"), {
      target: { value: "RTW" },
    });
    expect(screen.getByAltText("Vorschau").getAttribute("src")).not.toBe(
      before,
    );
  });

  it("drops Kurzbezeichnung and Organisationsname without tactical sign", async () => {
    const onSubmit = vi.fn();
    render(
      <AdvancedSymbolForm
        initial={{
          grundzeichen: "kraftfahrzeug-landgebunden",
          kurzbezeichnung: "RTW",
          organisationsname: "DRK",
          text: "RTW 1",
        }}
        submitLabel="Speichern"
        onSubmit={onSubmit}
      />,
    );
    await userEvent.click(
      screen.getByRole("switch", { name: "Ohne taktisches Zeichen" }),
    );
    expect(
      screen.getByRole("textbox", { name: "Kurzbezeichnung im Zeichen" }),
    ).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
    expect(onSubmit).toHaveBeenCalledWith({ text: "RTW 1" });
  });

  it("places a Kartenzeichen without tactical sign, only with its Bezeichnung", async () => {
    const onSubmit = vi.fn();
    render(<AdvancedSymbolForm submitLabel="Platzieren" onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText("Bezeichnung"), {
      target: { value: "Zugtrupp" },
    });
    await userEvent.click(
      screen.getByRole("switch", { name: "Ohne taktisches Zeichen" }),
    );

    expect(screen.queryByAltText("Vorschau")).toBeNull();
    expect(
      screen.getByRole("combobox", { name: "Grundzeichen" }),
    ).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Platzieren" }));
    expect(onSubmit).toHaveBeenCalledWith({ text: "Zugtrupp" });
  });

  it("keeps a Kartenzeichen without tactical sign so when editing it", () => {
    render(
      <AdvancedSymbolForm
        initial={{ text: "Zugtrupp" }}
        submitLabel="Speichern"
        onSubmit={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("switch", { name: "Ohne taktisches Zeichen" }),
    ).toBeChecked();
  });
});
