import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CHANNEL_NAME, openWindowLink } from "@/map/window-link";
import {
  act,
  render,
  routerRefresh,
  routerReplace,
  screen,
  waitFor,
  within,
} from "@/test/render";
import {
  type DashboardChoice,
  DashboardView,
  type DashboardViewProps,
} from "./DashboardView";
import { dashboardData, NOW } from "./data.fixtures";
import {
  readDeviceSettings,
  STORAGE_KEY,
  writeDeviceSettings,
} from "./device-settings";
import { STANDARD_LAYOUT } from "./layout";

const STANDARD: DashboardChoice = {
  id: "d-standard",
  name: "Standard",
  standard: true,
  layout: STANDARD_LAYOUT,
};
const CLOCK_ONLY: DashboardChoice = {
  id: "d-uhr",
  name: "Nur Uhr",
  standard: false,
  layout: {
    widgets: [
      { id: "uhr-1", kind: "uhr", x: 0, y: 0, w: 4, h: 2, settings: {} },
    ],
  },
};

const NOTE_ONLY: DashboardChoice = {
  id: "d-notiz",
  name: "Nur Notiz",
  standard: false,
  layout: {
    widgets: [
      {
        id: "notiz-1",
        kind: "notiz",
        x: 0,
        y: 0,
        w: 4,
        h: 2,
        settings: { size: "normal" },
      },
    ],
  },
};

const links: { close(): void }[] = [];
afterEach(() => {
  for (const l of links.splice(0)) l.close();
  localStorage.clear();
  vi.clearAllMocks();
});

function show(props: Partial<DashboardViewProps> = {}) {
  const callbacks = {
    onCreate: vi.fn(async () => ({ id: "d-neu" })),
    onSave: vi.fn(async () => ({})),
    onDelete: vi.fn(async () => ({})),
  };
  const connection = { connected: true };
  const onChanged: (() => void)[] = [];
  const view = (more: Partial<DashboardViewProps> = {}) => (
    <DashboardView
      data={dashboardData()}
      dashboards={[STANDARD, CLOCK_ONLY]}
      canEdit
      {...callbacks}
      eventsHook={(_, changed) => {
        onChanged.push(changed);
        return connection;
      }}
      clock={() => NOW}
      {...props}
      {...more}
    />
  );
  const result = render(view());
  return { ...result, ...callbacks, connection, onChanged, view };
}

const regions = () =>
  screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"));

describe("DashboardView", () => {
  it("shows the head and the Bausteine of the Standard dashboard", () => {
    show();
    expect(screen.getByText("2026-014 · Stadtlauf")).toBeInTheDocument();
    expect(regions()).toEqual([
      "Fahrzeuge",
      "Statusübersicht",
      "Patienten",
      "Uhr",
      "Einsätze",
      "ETB",
    ]);
  });

  it("shows the dashboard this device chose and remembers a new choice", async () => {
    writeDeviceSettings({ dashboardId: "d-uhr", zoom: 100 });
    show();
    expect(regions()).toEqual(["Uhr"]);

    await userEvent.click(screen.getByRole("combobox", { name: "Dashboard" }));
    await userEvent.click(
      await screen.findByRole("option", { name: "Standard" }),
    );

    expect(regions()).toHaveLength(6);
    expect(readDeviceSettings().dashboardId).toBe("d-standard");
  });

  it("falls back to Standard when the chosen dashboard is gone", () => {
    writeDeviceSettings({ dashboardId: "weg", zoom: 100 });
    show();
    expect(regions()).toHaveLength(6);
  });

  it("reloads on every live event", () => {
    const { onChanged } = show();
    onChanged.at(-1)?.();
    expect(routerRefresh).toHaveBeenCalled();
  });

  it("as a display, looks again at the given interval", () => {
    vi.useFakeTimers();
    try {
      show({ lookAgainMs: 30_000, canEdit: false });
      routerRefresh.mockClear();
      act(() => vi.advanceTimersByTime(30_000));
      expect(routerRefresh).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the last state with a note when the connection is lost", () => {
    const { connection, rerender, view } = show();
    connection.connected = false;
    rerender(view());
    expect(screen.getByRole("status")).toHaveTextContent(
      "Stand 20:00 · keine Verbindung",
    );
    expect(regions()).toHaveLength(6);
  });

  it("remembers the zoom per device", async () => {
    const { container } = show();
    await userEvent.click(screen.getByRole("button", { name: "Zoom" }));
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "150 %" }),
    );

    const root = container.querySelector(".dashboard") as HTMLElement;
    expect(root.style.getPropertyValue("--dashboard-zoom")).toBe("1.5");
    expect(readDeviceSettings()).toMatchObject({ zoom: 150 });
  });

  it("offers the app's Darstellung instead of its own dark switch", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "Darstellung" }));
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Dunkel" }),
    );

    expect(document.documentElement).toHaveAttribute(
      "data-mantine-color-scheme",
      "dark",
    );
    expect(
      screen.queryByRole("button", { name: "Dunkles Design" }),
    ).not.toBeInTheDocument();
  });

  it("takes over the old dark switch of the device once", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ dashboardId: null, zoom: 100, dark: true }),
    );
    show();

    expect(localStorage.getItem("mantine-color-scheme-value")).toBe("dark");
    expect(localStorage.getItem(STORAGE_KEY)).not.toContain("dark");
  });

  it("offers no editing to a Führungsassistenz", () => {
    show({ canEdit: false });
    expect(
      screen.queryByRole("button", { name: "Dashboard bearbeiten" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Neues Dashboard als Kopie" }),
    ).not.toBeInTheDocument();
  });

  it("adds a Baustein, renames and saves the dashboard", async () => {
    writeDeviceSettings({ dashboardId: "d-uhr", zoom: 100 });
    const { onSave } = show();
    await userEvent.click(
      screen.getByRole("button", { name: "Dashboard bearbeiten" }),
    );
    const name = screen.getByRole("textbox", { name: "Name des Dashboards" });
    await userEvent.clear(name);
    await userEvent.type(name, "Wand");
    await userEvent.click(screen.getByRole("button", { name: "Baustein" }));
    await userEvent.click(
      await screen.findByRole("menuitem", { name: /^Stärke/ }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Fertig" }));

    expect(onSave).toHaveBeenCalledWith("d-uhr", "Wand", {
      widgets: [
        CLOCK_ONLY.layout.widgets[0],
        expect.objectContaining({ id: "staerke-1", kind: "staerke", y: 2 }),
      ],
    });
    // Bis der Server bestätigt, bleibt das Gespeicherte stehen.
    expect(regions()).toEqual(["Uhr", "Stärke"]);
    expect(
      screen.queryByRole("button", { name: "Fertig" }),
    ).not.toBeInTheDocument();
    expect(routerRefresh).toHaveBeenCalled();
  });

  it("removes and sets up a Baustein while editing, and cancels without saving", async () => {
    writeDeviceSettings({ dashboardId: "d-uhr", zoom: 100 });
    const { onSave } = show();
    await userEvent.click(
      screen.getByRole("button", { name: "Dashboard bearbeiten" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Uhr einstellen" }),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent("keine Einstellungen");
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Abbrechen",
      }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Uhr entfernen" }),
    );
    expect(screen.getByText(/noch keine Bausteine/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Abbrechen" }));

    expect(regions()).toEqual(["Uhr"]);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("shows the error of a refused save and stays in the edit mode", async () => {
    const { onSave } = show();
    onSave.mockResolvedValueOnce({ error: "Der Name darf nicht leer sein." });
    await userEvent.click(
      screen.getByRole("button", { name: "Dashboard bearbeiten" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Fertig" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Der Name darf nicht leer sein.",
    );
    expect(screen.getByRole("button", { name: "Fertig" })).toBeInTheDocument();
  });

  it("creates a copy and shows it on this device", async () => {
    const { onCreate } = show();
    await userEvent.click(
      screen.getByRole("button", { name: "Neues Dashboard als Kopie" }),
    );
    await userEvent.type(
      within(screen.getByRole("dialog")).getByRole("textbox", { name: "Name" }),
      "Zelt",
    );
    await userEvent.click(screen.getByRole("button", { name: "Anlegen" }));

    expect(onCreate).toHaveBeenCalledWith("Zelt", "d-standard");
    await waitFor(() => expect(readDeviceSettings().dashboardId).toBe("d-neu"));
  });

  it("deletes a dashboard after asking and falls back to Standard", async () => {
    writeDeviceSettings({ dashboardId: "d-uhr", zoom: 100 });
    const { onDelete } = show();
    await userEvent.click(
      screen.getByRole("button", { name: "Dashboard bearbeiten" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Dashboard löschen" }),
    );
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Löschen",
      }),
    );
    expect(onDelete).toHaveBeenCalledWith("d-uhr");
    await waitFor(() => expect(readDeviceSettings().dashboardId).toBeNull());
  });

  it("does not offer to delete Standard", async () => {
    show();
    await userEvent.click(
      screen.getByRole("button", { name: "Dashboard bearbeiten" }),
    );
    expect(
      screen.queryByRole("button", { name: "Dashboard löschen" }),
    ).not.toBeInTheDocument();
  });

  describe("with the main window of this computer", () => {
    function mainWindow(frameOperationId: string) {
      const received: unknown[] = [];
      const channel = new BroadcastChannel(CHANNEL_NAME);
      channel.addEventListener("message", (e) => received.push(e.data));
      const link = openWindowLink({
        role: "main",
        frameOperationId,
        channel,
        onMessage: (m) => received.push(m),
      });
      links.push(link);
      return received;
    }

    it("opens an Einsatz in the main window", async () => {
      const id = dashboardData().frameOperation.id;
      const received = mainWindow(id);
      show();
      await userEvent.click(
        screen.getByRole("button", { name: "E 1 im Hauptfenster öffnen" }),
      );
      await waitFor(() =>
        expect(received).toContainEqual({
          kind: "open-incident",
          frameOperationId: id,
          number: 1,
        }),
      );
    });

    it("follows the main window into another Rahmeneinsatz", async () => {
      mainWindow("0b6d8f6e-5c1a-4c7e-9a0d-2f3e4d5c6b7a");
      show();
      await waitFor(() =>
        expect(routerReplace).toHaveBeenCalledWith(
          "/rahmeneinsaetze/0b6d8f6e-5c1a-4c7e-9a0d-2f3e4d5c6b7a/dashboard",
        ),
      );
    });

    it("stays when the main window shows no Rahmeneinsatz", async () => {
      mainWindow("");
      show();
      await act(() => new Promise((r) => setTimeout(r, 50)));
      expect(routerReplace).not.toHaveBeenCalled();
    });
  });

  it("lets Admin and Führung change the note of this Rahmeneinsatz", async () => {
    const user = userEvent.setup();
    const onSaveNote = vi.fn(async () => ({}));
    show({ dashboards: [NOTE_ONLY], onSaveNote });
    await user.click(screen.getByRole("button", { name: "Notiz ändern" }));
    await user.click(screen.getByRole("button", { name: "Speichern" }));
    expect(onSaveNote).toHaveBeenCalledWith(
      dashboardData().frameOperation.id,
      "Kanal 1: Führung\nKanal 2: Sanität",
    );
  });

  it("offers others no change of the note", () => {
    show({ dashboards: [NOTE_ONLY], canEdit: false, onSaveNote: vi.fn() });
    expect(
      screen.queryByRole("button", { name: "Notiz ändern" }),
    ).not.toBeInTheDocument();
  });
});
