import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { DeviceShell, type DeviceShellProps } from "./DeviceShell";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const noEvents = (() => ({
  connected: true,
})) as unknown as DeviceShellProps["eventsHook"];

function renderShell(overrides: Partial<DeviceShellProps> = {}) {
  render(
    <DeviceShell
      deviceLabel="UHS 1 · UHS-Gerät 1"
      operator="Anna"
      frameOperationName="Stadtlauf"
      locks={false}
      onLock={async () => ({})}
      onActivity={async () => ({})}
      eventsHook={noEvents}
      {...overrides}
    >
      <p>Inhalt</p>
    </DeviceShell>,
  );
}

describe("DeviceShell", () => {
  it("leads from a page of the device back to its overview", () => {
    renderShell({ back: { href: "/patienten", label: "Übersicht" } });
    expect(screen.getByRole("link", { name: "Übersicht" })).toHaveAttribute(
      "href",
      "/patienten",
    );
  });

  it("leads from the handover view back to the protocol", () => {
    renderShell({ back: { href: "/patienten/12", label: "P 12" } });
    expect(screen.getByRole("link", { name: "P 12" })).toHaveAttribute(
      "href",
      "/patienten/12",
    );
  });

  it("offers no way back on the overview itself", () => {
    renderShell();
    expect(screen.queryByRole("link", { name: "Übersicht" })).toBeNull();
    expect(screen.getByText("UHS 1 · UHS-Gerät 1 · Anna")).toBeInTheDocument();
  });
});
