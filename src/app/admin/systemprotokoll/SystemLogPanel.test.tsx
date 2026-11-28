import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/render";
import {
  type SystemLogItem,
  SystemLogPanel,
  type SystemLogPanelProps,
} from "./SystemLogPanel";

const entry = (
  id: string,
  text: string,
  over: Partial<SystemLogItem> = {},
) => ({
  id,
  occurredAt: "2026-11-28T12:00:00Z",
  actor: "anna",
  text,
  ip: "192.168.17.0",
  ...over,
});

function setup(over: Partial<SystemLogPanelProps> = {}) {
  const props: SystemLogPanelProps = {
    initialPage: {
      entries: [entry("2", "zweiter"), entry("1", "erster")],
      hasMore: true,
    },
    onLoad: vi.fn(async () => ({
      page: { entries: [entry("0", "nullter")], hasMore: false },
    })),
    ...over,
  };
  render(<SystemLogPanel {...props} />);
  return props;
}

const rowTexts = () => screen.getAllByRole("row").map((r) => r.textContent);

describe("SystemLogPanel", () => {
  it("shows each entry with time in Berlin, Nutzer and shortened IP address", () => {
    setup({
      initialPage: {
        entries: [
          entry("1", "Anmeldung von „anna“ mit Passwort"),
          entry("2", "Anmeldung mit unbekanntem Nutzernamen fehlgeschlagen", {
            occurredAt: "2026-11-28T12:01:00Z",
            actor: null,
            ip: null,
          }),
        ],
        hasMore: false,
      },
    });
    expect(rowTexts()).toEqual([
      "ZeitEreignisNutzerIP-Netz",
      "28.11.26, 13:00:00Anmeldung von „anna“ mit Passwortanna192.168.17.0",
      "28.11.26, 13:01:00Anmeldung mit unbekanntem Nutzernamen fehlgeschlagen––",
    ]);
  });

  it("loads older entries after the oldest one shown and appends them", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("button", { name: "Ältere laden" }));
    expect(props.onLoad).toHaveBeenCalledWith("alle", "1");
    await waitFor(() =>
      expect(screen.getByText("nullter")).toBeInTheDocument(),
    );
    expect(screen.getByText("zweiter")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ältere laden" })).toBeNull();
  });

  it("shows only the chosen kind of entries, from the newest", async () => {
    const props = setup({
      onLoad: vi.fn(async () => ({
        page: { entries: [entry("9", "Nutzer angelegt")], hasMore: false },
      })),
    });
    await userEvent.selectOptions(screen.getByLabelText("Art"), "Nutzerkonten");
    expect(props.onLoad).toHaveBeenCalledWith("nutzerkonten", null);
    await waitFor(() =>
      expect(screen.getByText("Nutzer angelegt")).toBeInTheDocument(),
    );
    expect(screen.queryByText("zweiter")).toBeNull();
  });

  it("keeps the previous kind and its entries when switching fails", async () => {
    setup({ onLoad: async () => ({ error: "Das hat nicht geklappt." }) });
    await userEvent.selectOptions(screen.getByLabelText("Art"), "Anmeldungen");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Das hat nicht geklappt.",
    );
    expect(screen.getByLabelText("Art")).toHaveValue("alle");
    expect(screen.getByText("zweiter")).toBeInTheDocument();
  });

  it("shows an error the loading returns", async () => {
    setup({ onLoad: async () => ({ error: "Ungültige ID." }) });
    await userEvent.click(screen.getByRole("button", { name: "Ältere laden" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ungültige ID.");
  });

  it("says when there is nothing yet", () => {
    setup({ initialPage: { entries: [], hasMore: false } });
    expect(screen.getByText("Noch keine Einträge.")).toBeInTheDocument();
  });
});
