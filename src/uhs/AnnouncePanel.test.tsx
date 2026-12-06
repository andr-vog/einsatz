import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { AnnouncePanel, type AnnouncePanelProps } from "./AnnouncePanel";

const STATIONS = [
  { id: "uhs-1", name: "UHS 1" },
  { id: "uhs-2", name: "UHS 2" },
];

function renderPanel(over: Partial<AnnouncePanelProps> = {}) {
  const props: AnnouncePanelProps = {
    recordId: "r1",
    stations: STATIONS,
    current: null,
    onAnnounce: vi.fn(async () => ({})),
    onWithdraw: vi.fn(async () => ({})),
    ...over,
  };
  render(<AnnouncePanel {...props} />);
  return props;
}

describe("AnnouncePanel", () => {
  it("announces at the chosen UHS with the arrival in minutes", async () => {
    const props = renderPanel();

    await userEvent.click(
      screen.getByRole("button", { name: "An UHS ankündigen" }),
    );
    await userEvent.selectOptions(screen.getByLabelText("UHS"), "uhs-2");
    await userEvent.click(screen.getByText("10 min"));
    await userEvent.click(
      screen.getByRole("button", { name: "Bei UHS 2 ankündigen" }),
    );

    expect(props.onAnnounce).toHaveBeenCalledWith("r1", "uhs-2", 10);
  });

  it("announces without arrival time and without choosing the only UHS", async () => {
    const props = renderPanel({ stations: [STATIONS[0]] });

    await userEvent.click(
      screen.getByRole("button", { name: "An UHS ankündigen" }),
    );
    expect(screen.queryByLabelText("UHS")).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Bei UHS 1 ankündigen" }),
    );

    expect(props.onAnnounce).toHaveBeenCalledWith("r1", "uhs-1", null);
  });

  it("shows a current announcement and withdraws it", async () => {
    const props = renderPanel({
      current: { stationId: "uhs-1", expectedAt: "2026-12-06T10:50:00Z" },
    });

    expect(
      screen.getByText("Angekündigt bei UHS 1 · Eintreffen ca. 11:50"),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Zurückziehen" }));

    expect(props.onWithdraw).toHaveBeenCalledWith("r1");
  });

  it("shows an error returned by the server", async () => {
    renderPanel({
      stations: [STATIONS[0]],
      onAnnounce: vi.fn(async () => ({ error: "Stelle nicht gefunden." })),
    });
    await userEvent.click(
      screen.getByRole("button", { name: "An UHS ankündigen" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Bei UHS 1 ankündigen" }),
    );

    expect(await screen.findByText("Stelle nicht gefunden.")).toBeVisible();
  });

  it("is not there without a UHS", () => {
    renderPanel({ stations: [] });
    expect(screen.queryByText("An UHS ankündigen")).toBeNull();
  });
});
