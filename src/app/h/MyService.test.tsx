import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NO_ROUTE } from "@/journal/entry-route";
import { clearOfflineQueue, enqueue } from "@/journal/offline-queue";
import {
  act,
  cleanup,
  render,
  routerRefresh,
  screen,
  waitFor,
} from "@/test/render";
import { MyService, type MyServiceEntryProps } from "./MyService";

const BASE = {
  displayName: "Vico Vogelgesang (STM)",
  username: "STMVicoVogelgesang",
  logout: vi.fn(async () => {}),
  eventsHook: vi.fn(() => ({ connected: true })),
  stepUp: {
    hasTotp: true,
    passkeys: true,
    onPasskeyOptions: vi.fn(async () => ({})),
    onPasskey: vi.fn(async () => ({})),
    onTotp: vi.fn(async () => ({})),
  },
};

const ENTRY: MyServiceEntryProps = {
  frameOperationId: "f1",
  frameOperationName: "Stadtlauf",
  since: "2026-12-06T08:00:00.000Z",
  assignment: null,
  note: null,
};

const ON_RTW: MyServiceEntryProps = {
  ...ENTRY,
  assignment: {
    place: "fahrzeug",
    placeName: "RTW 1/83-1",
    functionLabel: "Helfer",
    colleagues: [{ name: "Lea Lang (STM)", functionLabel: "Fahrzeugführer" }],
  },
  note: "Kanal 2\nTreffpunkt Rathaus",
};

afterEach(() => {
  cleanup();
  clearOfflineQueue();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  routerRefresh.mockClear();
});

describe("MyService", () => {
  it("sends ETB entries this device wrote offline, also after the Rahmeneinsatz closed and the Lageansicht is gone", async () => {
    enqueue({
      journalId: "f1",
      target: { kind: "rahmeneinsatz", id: "f1" },
      content: { text: "Lage ruhig", ...NO_ROUTE },
      device: {
        id: "d1",
        author: "Vico Vogelgesang (STM)",
        recordedAt: "2026-12-19T17:59:55.000Z",
      },
    });
    let arrive: (v: object) => void = () => {};
    const send = vi.fn(
      () => new Promise<object>((resolve) => (arrive = resolve)),
    );
    render(
      <MyService
        {...BASE}
        entries={[]}
        offlineJournal={{ author: "Vico Vogelgesang (STM)", send }}
      />,
    );

    expect(
      await screen.findByText(/1 ETB-Eintrag dieses Geräts wird übertragen/),
    ).toBeVisible();
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith(
        { kind: "rahmeneinsatz", id: "f1" },
        expect.objectContaining({ text: "Lage ruhig" }),
        expect.objectContaining({ id: "d1" }),
      ),
    );
    await act(async () => arrive({}));
    await waitFor(() => expect(screen.queryByText(/ETB-Eintrag/)).toBeNull());
  });

  it("names entries the server refused, so they can be copied from the queue", async () => {
    enqueue({
      journalId: "f1",
      target: { kind: "rahmeneinsatz", id: "f1" },
      content: { text: "Zu spät", ...NO_ROUTE },
      device: {
        id: "d2",
        author: "Vico Vogelgesang (STM)",
        recordedAt: "2026-12-17T17:59:55.000Z",
      },
    });
    const send = vi.fn(async () => ({ error: "Abgeschlossen" }));
    await act(async () => {
      render(
        <MyService
          {...BASE}
          entries={[]}
          offlineJournal={{ author: "Vico Vogelgesang (STM)", send }}
        />,
      );
    });

    expect(
      await screen.findByText(/1 ETB-Eintrag dieses Geräts nicht übertragen/),
    ).toBeVisible();
  });

  it("shows own refused entries with time, ETB and text, to copy and, after confirming, discard", async () => {
    const refused = (id: string, author: string) => ({
      journalId: "f1",
      target: {
        kind: "rahmeneinsatz" as const,
        id: "f1",
        label: "Stadtlauf",
      },
      content: { text: `Zu spät von ${author}`, ...NO_ROUTE },
      device: { id, author, recordedAt: "2026-12-17T17:59:55.000Z" },
      error: "Die Frist für Nachträge ist abgelaufen.",
    });
    enqueue(refused("d3", "Vico Vogelgesang (STM)"));
    enqueue(refused("d4", "Lea Lang (STM)"));
    render(
      <MyService
        {...BASE}
        entries={[]}
        offlineJournal={{
          author: "Vico Vogelgesang (STM)",
          send: vi.fn(async () => ({})),
        }}
      />,
    );

    expect(
      await screen.findByText("Zu spät von Vico Vogelgesang (STM)"),
    ).toBeVisible();
    expect(screen.queryByText("Zu spät von Lea Lang (STM)")).toBeNull();
    expect(screen.getByText("für Stadtlauf")).toBeVisible();
    expect(screen.getByText("erfasst 17.12.26, 18:59")).toBeVisible();
    expect(
      screen.getByText("Die Frist für Nachträge ist abgelaufen."),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Text kopieren" })).toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Verwerfen" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Ja, verwerfen" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByText("Zu spät von Vico Vogelgesang (STM)"),
      ).toBeNull(),
    );
  });

  it("follows changes every 30 seconds while the server answers", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    render(<MyService {...BASE} entries={[ENTRY]} />);

    await act(() => vi.advanceTimersByTimeAsync(30_000));

    expect(fetchMock).toHaveBeenCalledWith("/gesund", { cache: "no-store" });
    expect(routerRefresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Keine Verbindung/)).toBeNull();
  });

  it("does not reload without network, which would show the browser's error page, and says so until the server answers again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = vi.fn(async (): Promise<Response> => {
      throw new TypeError("Failed to fetch");
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<MyService {...BASE} entries={[ENTRY]} />);

    await act(() => vi.advanceTimersByTimeAsync(30_000));

    expect(routerRefresh).not.toHaveBeenCalled();
    expect(screen.getByText(/Keine Verbindung zum Server/)).toBeInTheDocument();

    fetchMock.mockImplementation(async () => new Response("ok"));
    await act(() => vi.advanceTimersByTimeAsync(30_000));

    expect(routerRefresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Keine Verbindung zum Server/)).toBeNull();
  });

  it("checks right away when the device reports its network back", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("ok")),
    );
    render(<MyService {...BASE} entries={[ENTRY]} />);

    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });

    await waitFor(() => expect(routerRefresh).toHaveBeenCalledTimes(1));
  });

  it("explains the Registrierungs-QR while the Helfer is in no Dienst", () => {
    render(<MyService {...BASE} entries={[]} />);
    expect(screen.getByText("Du bist gerade in keinem Dienst.")).toBeVisible();
    expect(screen.getByText(/Registrierungs-QR/)).toBeVisible();
  });

  it("names the Dienste the Helfer is present in until the Führung assigns them", () => {
    render(<MyService {...BASE} entries={[ENTRY]} />);
    expect(screen.getByText("Stadtlauf")).toBeVisible();
    expect(screen.getByText(/Anwesend seit/)).toBeVisible();
  });

  it("shows a helper on a vehicle the patients first, then crew and note, live", () => {
    render(
      <MyService
        {...BASE}
        entries={[ON_RTW]}
        patients={{ frameOperationId: "f1", node: <p>Patient erfassen</p> }}
      />,
    );
    expect(screen.getByText(/Stadtlauf/)).toHaveTextContent(
      "Stadtlauf: Helfer auf RTW 1/83-1",
    );
    expect(screen.getByText("Patient erfassen")).toBeVisible();
    expect(screen.getByText("Besatzung")).toBeVisible();
    expect(screen.getByText("Lea Lang (STM)")).toBeVisible();
    expect(screen.getByText(/Fahrzeugführer/)).toBeVisible();
    expect(screen.getByText("Hinweis der Führung")).toBeVisible();
    expect(screen.getByText(/Treffpunkt Rathaus/)).toBeVisible();
    expect(BASE.eventsHook).toHaveBeenCalledWith(
      "/patienten/events",
      expect.any(Function),
    );
  });

  it("shows a helper in a UHS the place, function and colleagues", () => {
    render(
      <MyService
        {...BASE}
        entries={[
          {
            ...ENTRY,
            assignment: {
              place: "uhs",
              placeName: "UHS 1",
              functionLabel: "UHS-Helfer",
              colleagues: [],
            },
          },
        ]}
      />,
    );
    expect(screen.getByRole("heading", { name: "UHS 1" })).toBeVisible();
    expect(screen.getByText("Mit dir in UHS 1")).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "Belegungstafel öffnen" }),
    ).toBeNull();
    expect(
      screen.getByText("Außer dir ist hier niemand eingeteilt."),
    ).toBeVisible();
  });

  it("leads the Führung from the Einteilung to the Lage", () => {
    render(
      <MyService
        {...BASE}
        entries={[
          {
            ...ENTRY,
            assignment: {
              place: "fuehrung",
              placeName: "Führung",
              functionLabel: "Einsatzleitung",
              colleagues: [],
            },
          },
        ]}
      />,
    );
    expect(screen.getByRole("link", { name: "Lage öffnen" })).toHaveAttribute(
      "href",
      "/rahmeneinsaetze/f1",
    );
    expect(
      screen.getByRole("link", { name: /Lageüberblick fürs Handy/ }),
    ).toHaveAttribute("href", "/m/f1");
  });

  it("leads to the own account and lets the Helfer log out", () => {
    render(<MyService {...BASE} entries={[]} />);
    expect(screen.getByRole("link", { name: /Konto/ })).toHaveAttribute(
      "href",
      "/account",
    );
    expect(screen.getByRole("button", { name: "Abmelden" })).toBeVisible();
  });

  it("leads Admin and Führung back to the Übersicht, without the Registrierungs-QR", () => {
    render(<MyService {...BASE} entries={[]} backToLead />);
    expect(screen.getByRole("link", { name: /Übersicht/ })).toHaveAttribute(
      "href",
      "/uebersicht",
    );
    expect(screen.queryByText(/Registrierungs-QR/)).toBeNull();
    expect(
      screen.getByText(/Wirst du in einem Rahmeneinsatz eingeteilt/),
    ).toBeVisible();
  });

  it("leads a UHS-Helfer to the Belegungstafel", () => {
    render(
      <MyService
        {...BASE}
        entries={[
          {
            ...ENTRY,
            assignment: {
              place: "uhs",
              placeName: "UHS 1",
              functionLabel: "UHS-Helfer",
              colleagues: [],
            },
          },
        ]}
        uhs={{ frameOperationId: "f1", open: true, needsTabletPin: false }}
      />,
    );
    expect(
      screen.getByRole("link", { name: "Belegungstafel öffnen" }),
    ).toHaveAttribute("href", "/patienten");
  });

  it("points to the account to set the Tablet-PIN for the UHS-Tablet", () => {
    render(
      <MyService
        {...BASE}
        entries={[
          {
            ...ENTRY,
            assignment: {
              place: "uhs",
              placeName: "UHS 1",
              functionLabel: "UHS-Helfer",
              colleagues: [],
            },
          },
        ]}
        uhs={{ frameOperationId: "f1", open: true, needsTabletPin: true }}
      />,
    );
    expect(
      screen.getByText(/In deiner UHS steht ein UHS-Tablet/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Tablet-PIN setzen" }),
    ).toHaveAttribute("href", "/account");
  });

  it("asks the UHS-Leitung for the second factor before the Belegungstafel", async () => {
    render(
      <MyService
        {...BASE}
        entries={[
          {
            ...ENTRY,
            assignment: {
              place: "uhs",
              placeName: "UHS 1",
              functionLabel: "UHS-Leitung",
              colleagues: [],
            },
          },
        ]}
        uhs={{ frameOperationId: "f1", open: false, needsTabletPin: false }}
      />,
    );
    expect(
      screen.queryByRole("link", { name: "Belegungstafel öffnen" }),
    ).toBeNull();
    expect(screen.getByText(/bestätigst du dich einmal/)).toBeVisible();
    await userEvent.type(
      screen.getByLabelText(/Code aus der Authenticator-App/),
      "123456",
    );
    await userEvent.click(screen.getByRole("button", { name: "Bestätigen" }));
    await waitFor(() =>
      expect(BASE.stepUp.onTotp).toHaveBeenCalledWith("123456"),
    );
  });
});
