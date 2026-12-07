import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@/test/render";
import { DeviceWaiting, LOOK_AGAIN_MS } from "./DeviceWaiting";

afterEach(() => vi.useRealTimers());

describe("DeviceWaiting", () => {
  it("names the device and says who allocates it", () => {
    render(
      <DeviceWaiting
        name="ELW-Anzeige"
        kind="anzeige"
        logout={async () => {}}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "ELW-Anzeige" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Anzeige · nicht zugeteilt")).toBeInTheDocument();
    expect(screen.getByText(/das Dashboard/)).toBeInTheDocument();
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
        kind="anzeige"
        logout={async () => {}}
        reload={reload}
      />,
    );

    act(() => vi.advanceTimersByTime(LOOK_AGAIN_MS - 1));
    expect(reload).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("says that a UHS-Tablet waits for its UHS", () => {
    render(
      <DeviceWaiting name="UHS-Tablet-1" kind="uhs" logout={async () => {}} />,
    );
    expect(
      screen.getByText("UHS-Tablet · nicht zugeteilt"),
    ).toBeInTheDocument();
    expect(screen.getByText(/einer UHS zu/)).toBeInTheDocument();
  });

  it("says that a BR-Tablet waits for its Bereitstellungsraum", () => {
    render(
      <DeviceWaiting
        name="BR-Tablet-1"
        kind="bereitstellungsraum"
        logout={async () => {}}
      />,
    );
    expect(screen.getByText("BR-Tablet · nicht zugeteilt")).toBeInTheDocument();
    expect(
      screen.getByText(/einem Bereitstellungsraum zu/),
    ).toBeInTheDocument();
  });
});
