import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@/test/render";
import { DeviceWaiting, LOOK_AGAIN_MS } from "./DeviceWaiting";

afterEach(() => vi.useRealTimers());

describe("DeviceWaiting", () => {
  it("names the device and says who allocates it", () => {
    render(<DeviceWaiting name="ELW-Anzeige" logout={async () => {}} />);

    expect(
      screen.getByRole("heading", { name: "ELW-Anzeige" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Anzeige · nicht zugeteilt")).toBeInTheDocument();
    expect(screen.getByText(/unter „Einteilung“ zu/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Abmelden" }),
    ).toBeInTheDocument();
  });

  it("looks again every 30 seconds", () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    render(
      <DeviceWaiting
        name="ELW-Anzeige"
        logout={async () => {}}
        reload={reload}
      />,
    );

    act(() => vi.advanceTimersByTime(LOOK_AGAIN_MS - 1));
    expect(reload).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
