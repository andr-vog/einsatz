import { describe, expect, it } from "vitest";
import { render, screen } from "@/test/render";
import { HolderChain } from "./RecordView";
import type { RecordData } from "./record-data";

const data = (placements: RecordData["placements"]) =>
  ({
    holders: [
      { holder: "UHS 1", since: "2026-12-05T09:00:00.000Z", until: null },
    ],
    placements,
  }) as RecordData;

describe("HolderChain", () => {
  it("lists the Bereiche the record lay in below who held it", () => {
    render(
      <HolderChain
        data={data([
          {
            section: "UHS 1 · Sichtung",
            since: "2026-12-05T09:05:00.000Z",
            until: "2026-12-05T09:20:00.000Z",
          },
          {
            section: "UHS 1 · Behandlung liegend",
            since: "2026-12-05T09:20:00.000Z",
            until: null,
          },
        ])}
      />,
    );
    expect(screen.getByText("Bereiche")).toBeInTheDocument();
    expect(screen.getByText(/^UHS 1 · Sichtung: .* bis /)).toBeInTheDocument();
    expect(
      screen.getByText(/^UHS 1 · Behandlung liegend: [^b]*$/),
    ).toBeInTheDocument();
  });

  it("says nothing about Bereiche when the record never lay in one", () => {
    render(<HolderChain data={data([])} />);
    expect(screen.queryByText("Bereiche")).toBeNull();
  });
});
