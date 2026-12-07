import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { SetupLinkModal, setupUrl } from "./SetupLinkModal";

const LINK = { token: "tok-123", expiresAt: "2026-12-04T18:00:00Z" };

describe("SetupLinkModal", () => {
  it("builds the address on this server", () => {
    expect(setupUrl("tok-123")).toBe(
      `${window.location.origin}/einrichten/tok-123`,
    );
  });

  it("copies the address", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    render(<SetupLinkModal username="el-nord" link={LINK} onClose={vi.fn()} />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Adresse kopieren" }),
    );
    expect(writeText).toHaveBeenCalledWith(setupUrl("tok-123"));
    expect(
      await screen.findByRole("button", { name: "Kopiert" }),
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("closes with Fertig and shows nothing without a link", async () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <SetupLinkModal username="el-nord" link={LINK} onClose={onClose} />,
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Fertig" }),
    );
    expect(onClose).toHaveBeenCalled();
    rerender(
      <SetupLinkModal username="el-nord" link={null} onClose={onClose} />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says to open the link of a Funktionskonto on the device itself", async () => {
    render(
      <SetupLinkModal
        username="ELW-Anzeige"
        device
        link={LINK}
        onClose={vi.fn()}
      />,
    );
    expect(
      await screen.findByText(/Auf dem Gerät ELW-Anzeige selbst öffnen/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Mit dem Handy/)).toBeNull();
  });
});
