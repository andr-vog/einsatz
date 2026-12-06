import { afterEach, describe, expect, it, vi } from "vitest";
import type { RunningFrameOperation } from "@/app/StartPage";
import { openWindowLink } from "@/map/window-link";
import { act, render, screen, waitFor } from "@/test/render";
import { DashboardWaiting, WAIT_FOR_MAIN_MS } from "./DashboardWaiting";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

const links: { close(): void }[] = [];
afterEach(() => {
  for (const l of links.splice(0)) l.close();
  replace.mockReset();
  vi.useRealTimers();
});

const op = (
  id: string,
  more: Partial<RunningFrameOperation> = {},
): RunningFrameOperation => ({
  id,
  name: `Dienst ${id}`,
  status: "active",
  kind: "frame",
  ...more,
});

function mainWindow(frameOperationId: string) {
  const link = openWindowLink({
    role: "main",
    frameOperationId,
    channel: new BroadcastChannel("einsatz:fenster"),
  });
  links.push(link);
}

describe("DashboardWaiting", () => {
  it("follows the main window of this computer into its Rahmeneinsatz", async () => {
    mainWindow("op-7");
    render(<DashboardWaiting running={[op("op-1"), op("op-7")]} />);
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/rahmeneinsaetze/op-7/dashboard"),
    );
  });

  it("waits for the main window when it shows no Rahmeneinsatz", async () => {
    mainWindow("");
    render(<DashboardWaiting running={[op("op-1")]} />);
    expect(
      await screen.findByText(/Sobald es einen öffnet, folgt das Dashboard/),
    ).toBeInTheDocument();
    await act(() => new Promise((r) => setTimeout(r, WAIT_FOR_MAIN_MS + 100)));
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows the only running Rahmeneinsatz without a main window", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(
      <DashboardWaiting
        running={[op("op-1"), op("op-2", { status: "planned" })]}
      />,
    );
    await act(() => vi.advanceTimersByTimeAsync(WAIT_FOR_MAIN_MS + 10));
    expect(replace).toHaveBeenCalledWith("/rahmeneinsaetze/op-1/dashboard");
  });

  it("offers a choice when several run", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(
      <DashboardWaiting
        running={[op("op-1"), op("op-2", { exercise: true })]}
      />,
    );
    await act(() => vi.advanceTimersByTimeAsync(WAIT_FOR_MAIN_MS + 10));
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Dienst op-1" })).toHaveAttribute(
      "href",
      "/rahmeneinsaetze/op-1/dashboard",
    );
    expect(screen.getByRole("link", { name: /Dienst op-2/ })).toHaveTextContent(
      "Übung",
    );
  });

  it("says when nothing runs", () => {
    render(<DashboardWaiting running={[]} />);
    expect(
      screen.getByText("Es läuft gerade kein Rahmeneinsatz."),
    ).toBeInTheDocument();
  });
});
