import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearOfflineQueue,
  enqueue,
  type QueuedEntry,
  queueAsText,
  queuedEntries,
} from "@/journal/offline-queue";
import { act, cleanup, render, screen } from "@/test/render";
import { CONNECTION_LOST_LABEL, OfflineIndicator } from "./OfflineIndicator";

const queued = (id: string, error?: string): QueuedEntry => ({
  journalId: "op-1",
  content: { text: "Pegel", sender: null, recipient: null, channel: null },
  device: { id, recordedAt: "2026-12-06T13:32:00.000Z", author: "anna" },
  ...(error ? { error } : {}),
});

afterEach(() => {
  cleanup();
  act(() => clearOfflineQueue());
  vi.restoreAllMocks();
});

describe("OfflineIndicator", () => {
  it("announces the live state as a status, so screen readers read its label", () => {
    render(
      <OfflineIndicator
        connected
        loadedAt={new Date("2026-12-19T14:02:00Z")}
      />,
    );

    expect(
      screen.getByRole("status", {
        name: "Live verbunden, zuletzt geladen 15:02:00",
      }),
    ).toBeInTheDocument();
  });

  it("shows a quiet „Live“ with the time of the last load while connected with nothing waiting", () => {
    render(
      <OfflineIndicator
        connected
        loadedAt={new Date("2026-12-19T14:02:00Z")}
      />,
    );

    expect(screen.queryByRole("button")).toBeNull();
    expect(
      screen.getByLabelText("Live verbunden, zuletzt geladen 15:02:00"),
    ).toHaveTextContent("Live · 15:02:00");
  });

  it("shows only „Live“ on the phone, the time in the label", () => {
    render(
      <OfflineIndicator
        connected
        compact
        loadedAt={new Date("2026-12-19T14:02:00Z")}
      />,
    );
    expect(
      screen.getByLabelText("Live verbunden, zuletzt geladen 15:02:00"),
    ).toHaveTextContent(/^Live$/);
  });

  it("says the connection is being set up until it stands, not yet „Live“", () => {
    render(
      <OfflineIndicator
        connected
        connecting
        loadedAt={new Date("2026-12-19T14:02:00Z")}
      />,
    );
    expect(screen.queryByText(/^Live/)).toBeNull();
    expect(
      screen.getByRole("status", {
        name: "Verbindung wird aufgebaut, Stand 15:02:00",
      }),
    ).toHaveTextContent("Verbindung wird aufgebaut");
  });

  it("names the time of the last load as the shown state when offline", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(
      <OfflineIndicator
        connected
        loadedAt={new Date("2026-12-19T13:40:00Z")}
      />,
    );

    const button = screen.getByRole("button", { name: CONNECTION_LOST_LABEL });
    expect(button).toHaveTextContent("Offline · Stand 14:40");
    await userEvent.click(button);
    expect(
      await screen.findByText(/Die Lage zeigt den Stand von 14:40\./),
    ).toBeInTheDocument();
  });

  it("says since when it is offline and how many entries wait, and explains it", async () => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-12-06T13:32:00Z"),
    });
    act(() => enqueue(queued("a")));
    act(() => enqueue(queued("b")));
    render(<OfflineIndicator connected={false} />);
    vi.useRealTimers();

    const button = screen.getByRole("button", { name: CONNECTION_LOST_LABEL });
    expect(button).toHaveTextContent("Offline seit 14:32 · 2 warten");
    await userEvent.click(button);
    expect(
      await screen.findByText(/Das ETB lässt sich weiter schreiben/),
    ).toBeInTheDocument();
    expect(
      screen.getByText("2 Einträge warten auf diesem Gerät."),
    ).toBeInTheDocument();
  });

  it("counts as offline when the browser reports no network, though the live connection still stands", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<OfflineIndicator connected compact />);

    expect(
      screen.getByRole("button", { name: CONNECTION_LOST_LABEL }),
    ).toBeInTheDocument();
  });

  it("shows entries still being sent once back online, and refused ones", () => {
    act(() => enqueue(queued("a")));
    render(<OfflineIndicator connected />);
    expect(
      screen.getByRole("button", { name: "1 Eintrag wird übertragen" }),
    ).toBeInTheDocument();

    act(() => enqueue(queued("b", "Der Rahmeneinsatz ist abgeschlossen.")));
    expect(
      screen.getByRole("button", { name: "1 Eintrag nicht übertragen" }),
    ).toBeInTheDocument();
  });

  it("copies all waiting entries as text, as a fallback", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    act(() => enqueue(queued("a")));
    act(() => enqueue(queued("b", "Der Rahmeneinsatz ist abgeschlossen.")));
    render(<OfflineIndicator connected={false} />);

    await userEvent.click(
      screen.getByRole("button", { name: CONNECTION_LOST_LABEL }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Alle Einträge kopieren" }),
    );

    expect(writeText).toHaveBeenCalledWith(queueAsText(queuedEntries()));
    Reflect.deleteProperty(navigator, "clipboard");
  });
});
