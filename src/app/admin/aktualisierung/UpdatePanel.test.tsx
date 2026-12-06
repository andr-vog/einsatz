import { act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateState } from "@/server/update/app-update";
import { render, screen, within } from "@/test/render";
import { POLL_MS, UpdatePanel } from "./UpdatePanel";

const RUNNING = "a".repeat(40);
const NEWEST = "b".repeat(40);

const STATE: UpdateState = {
  installed: true,
  running: RUNNING,
  checkedAt: new Date().toISOString(),
  checkedOut: RUNNING,
  latest: NEWEST,
  newCommits: [
    {
      commit: NEWEST,
      date: "2026-12-06T07:00:00.000Z",
      title: "Lagekarte schneller",
    },
  ],
  updateAvailable: true,
  run: null,
  pending: false,
  log: "",
};

const fetchMock = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const answer = (state: UpdateState) =>
  fetchMock.mockResolvedValueOnce(Response.json(state));

const poll = () => act(() => vi.advanceTimersByTimeAsync(POLL_MS));

const panel = (props: Partial<Parameters<typeof UpdatePanel>[0]> = {}) =>
  render(
    <UpdatePanel
      initialState={STATE}
      mayUpdate
      onCheck={vi.fn(async () => ({}))}
      onUpdate={vi.fn(async () => ({}))}
      {...props}
    />,
  );

describe("UpdatePanel", () => {
  it("explains how to set up a missing update service", () => {
    panel({ initialState: { ...STATE, installed: false } });
    expect(
      screen.getByText("Update-Dienst nicht eingerichtet"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows the running and the newest version and what is new", () => {
    panel();
    expect(screen.getByText(/Läuft:/)).toHaveTextContent(
      "Läuft: aaaaaaa · Neueste auf main: bbbbbbb",
    );
    expect(screen.getByText("Lagekarte schneller")).toBeInTheDocument();
  });

  it("says when the app is up to date and offers no update", () => {
    panel({ initialState: { ...STATE, updateAvailable: false } });
    expect(
      screen.getByText("Die App ist auf dem neuesten Stand."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Aktualisieren" }),
    ).toBeDisabled();
  });

  it("offers no update to a session without a second factor", () => {
    panel({ mayUpdate: false });
    expect(
      screen.getByRole("button", { name: "Aktualisieren" }),
    ).toBeDisabled();
    expect(
      screen.getByText(/Aktualisieren nur nach Anmeldung mit zweitem Faktor/),
    ).toBeInTheDocument();
  });

  it("orders the newest version after confirmation and follows the run to the restart", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onUpdate = vi.fn(async () => ({}));
    panel({ onUpdate });

    await user.click(screen.getByRole("button", { name: "Aktualisieren" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Aktualisieren" }),
    );
    expect(onUpdate).toHaveBeenCalledWith(NEWEST);
    expect(screen.getByText("wartet auf den Dienst")).toBeInTheDocument();

    answer({
      ...STATE,
      run: {
        state: "laeuft",
        startedAt: "2026-12-06T08:00:00.000Z",
        endedAt: null,
        target: NEWEST,
        message: "",
      },
      log: "==> Sicherung der Datenbank\n",
    });
    await poll();
    expect(fetchMock).toHaveBeenCalledWith("/admin/aktualisierung/stand", {
      cache: "no-store",
    });
    expect(screen.getByText("läuft")).toBeInTheDocument();
    expect(screen.getByLabelText("Protokoll")).toHaveTextContent(
      "==> Sicherung der Datenbank",
    );

    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await poll();
    expect(
      screen.getByText("Die App startet gerade neu …"),
    ).toBeInTheDocument();

    answer({
      ...STATE,
      running: NEWEST,
      checkedOut: NEWEST,
      updateAvailable: false,
      newCommits: [],
      run: {
        state: "ok",
        startedAt: "2026-12-06T08:00:00.000Z",
        endedAt: "2026-12-06T08:04:00.000Z",
        target: NEWEST,
        message: "Aktualisiert",
      },
    });
    await poll();
    expect(screen.getByText("erfolgreich")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Seite neu laden" }),
    ).toBeInTheDocument();

    fetchMock.mockClear();
    await poll();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows a refused order in the dialog", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    panel({
      onUpdate: vi.fn(async () => ({ error: "Ein Update läuft bereits." })),
    });
    await user.click(screen.getByRole("button", { name: "Aktualisieren" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Aktualisieren" }),
    );
    expect(dialog).toHaveTextContent("Ein Update läuft bereits.");
    await poll();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks the service to check and waits for its answer", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onCheck = vi.fn(async () => ({}));
    panel({ onCheck, initialState: { ...STATE, updateAvailable: false } });
    await user.click(screen.getByRole("button", { name: "Jetzt prüfen" }));
    expect(onCheck).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Jetzt prüfen" })).toBeDisabled();

    answer(STATE);
    await poll();
    expect(screen.getByText("Lagekarte schneller")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Jetzt prüfen" })).toBeEnabled();
  });

  it("warns when the service has been silent for hours", () => {
    panel({ initialState: { ...STATE, checkedAt: "2026-01-01T00:00:00Z" } });
    expect(
      screen.getByText(/Der Update-Dienst hat sich seit .* nicht gemeldet/),
    ).toBeInTheDocument();
  });
});
