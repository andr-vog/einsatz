import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ServiceKeyStatus } from "@/server/settings/service-keys";
import { render, screen, within } from "@/test/render";
import { ServiceKeysPanel } from "./ServiceKeysPanel";

const unset = (
  name: ServiceKeyStatus["name"],
  label: string,
  secret: boolean,
  service = "Traccar",
): ServiceKeyStatus => ({
  name,
  label,
  service,
  secret,
  source: null,
  shown: null,
  storedInAdmin: false,
  updatedAt: null,
  updatedBy: null,
});

const KEYS: ServiceKeyStatus[] = [
  {
    ...unset("W3W_API_KEY", "What3Words-API-Schlüssel", true, "What3Words"),
    source: "admin",
    storedInAdmin: true,
    updatedAt: "2026-12-05T20:00:00.000Z",
    updatedBy: "chef",
  },
  {
    ...unset("TRACCAR_URL", "Traccar-URL", false),
    source: "umgebung",
    shown: "https://env.example.org",
  },
  unset("TRACCAR_TOKEN", "Traccar-Token", true),
];

const row = (label: string) =>
  screen.getByRole("group", { name: label }) as HTMLElement;

describe("ServiceKeysPanel", () => {
  it("shows where each key comes from, never a secret", () => {
    render(
      <ServiceKeysPanel
        keys={KEYS}
        mayEdit
        onSet={vi.fn()}
        onClear={vi.fn()}
      />,
    );
    expect(row("What3Words-API-Schlüssel")).toHaveTextContent(
      "Hinterlegt von chef am 05.12.26, 21:00:00",
    );
    expect(row("Traccar-URL")).toHaveTextContent(
      "Aus der Umgebungsvariable TRACCAR_URL, hat Vorrang: https://env.example.org",
    );
    expect(row("Traccar-Token")).toHaveTextContent("Nicht gesetzt");
    expect(
      within(row("What3Words-API-Schlüssel")).getByLabelText("Neuer Wert"),
    ).toHaveValue("");
  });

  it("saves a new value and empties the field", async () => {
    const onSet = vi.fn(async () => ({}));
    render(
      <ServiceKeysPanel keys={KEYS} mayEdit onSet={onSet} onClear={vi.fn()} />,
    );
    const field = within(row("Traccar-Token")).getByLabelText("Neuer Wert");
    await userEvent.type(field, "abc123");
    await userEvent.click(
      within(row("Traccar-Token")).getByRole("button", { name: "Speichern" }),
    );
    expect(onSet).toHaveBeenCalledWith("TRACCAR_TOKEN", "abc123");
    expect(field).toHaveValue("");
  });

  it("removes a stored value", async () => {
    const onClear = vi.fn(async () => ({}));
    render(
      <ServiceKeysPanel
        keys={KEYS}
        mayEdit
        onSet={vi.fn()}
        onClear={onClear}
      />,
    );
    await userEvent.click(
      within(row("What3Words-API-Schlüssel")).getByRole("button", {
        name: "Entfernen",
      }),
    );
    expect(onClear).toHaveBeenCalledWith("W3W_API_KEY");
    expect(
      within(row("Traccar-Token")).queryByRole("button", { name: "Entfernen" }),
    ).toBeNull();
  });

  it("shows why saving failed", async () => {
    render(
      <ServiceKeysPanel
        keys={KEYS}
        mayEdit
        onSet={async () => ({ error: "TRACCAR_URL ist keine gültige URL." })}
        onClear={vi.fn()}
      />,
    );
    await userEvent.type(
      within(row("Traccar-Token")).getByLabelText("Neuer Wert"),
      "x",
    );
    await userEvent.click(
      within(row("Traccar-Token")).getByRole("button", { name: "Speichern" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "TRACCAR_URL ist keine gültige URL.",
    );
  });

  it("offers no changes without a second factor in this session", () => {
    render(
      <ServiceKeysPanel
        keys={KEYS}
        mayEdit={false}
        onSet={vi.fn()}
        onClear={vi.fn()}
      />,
    );
    expect(
      screen.getByText(/Ändern nur nach Anmeldung mit zweitem Faktor/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Neuer Wert")).toBeNull();
  });
});
