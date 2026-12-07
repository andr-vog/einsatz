import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/render";
import { ConvertToHelferModal } from "./ConvertToHelferModal";

const UNITS = [{ id: "u1", name: "OV Steinheim", abbreviation: "STM" }];

describe("ConvertToHelferModal", () => {
  it("asks for name and Gliederung and converts, saying the account stays deactivated", async () => {
    const onConvert = vi.fn(async () => ({}));
    const onClose = vi.fn();
    render(
      <ConvertToHelferModal
        account={{ id: "a1", username: "anna" }}
        units={UNITS}
        onConvert={onConvert}
        onClose={onClose}
      />,
    );
    expect(
      await screen.findByRole("dialog", { name: "In Helfer umwandeln" }),
    ).toHaveTextContent(/bleibt deaktiviert, bis du es unter „Helfer“/);
    await userEvent.type(screen.getByLabelText(/Vorname/), "Anna");
    await userEvent.type(screen.getByLabelText(/Nachname/), "Arndt");
    await userEvent.selectOptions(
      screen.getByLabelText(/Gliederung/),
      "OV Steinheim (STM)",
    );
    await userEvent.click(screen.getByRole("button", { name: "Umwandeln" }));
    expect(onConvert).toHaveBeenCalledWith("a1", {
      firstName: "Anna",
      lastName: "Arndt",
      organizationalUnitId: "u1",
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("shows the error and stays open", async () => {
    const onClose = vi.fn();
    render(
      <ConvertToHelferModal
        account={{ id: "e1", username: "el" }}
        units={UNITS}
        onConvert={async () => ({ error: "Gibt es schon." })}
        onClose={onClose}
      />,
    );
    await screen.findByRole("dialog");
    await userEvent.type(screen.getByLabelText(/Vorname/), "E");
    await userEvent.type(screen.getByLabelText(/Nachname/), "M");
    await userEvent.selectOptions(
      screen.getByLabelText(/Gliederung/),
      "OV Steinheim (STM)",
    );
    await userEvent.click(screen.getByRole("button", { name: "Umwandeln" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Gibt es schon.",
    );
    expect(onClose).not.toHaveBeenCalled();
  });
});
