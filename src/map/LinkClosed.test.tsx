import { describe, expect, it } from "vitest";
import { render, screen } from "@/test/render";
import { LinkClosed } from "./LinkClosed";

describe("LinkClosed", () => {
  it("shows a neutral message that names no reason", () => {
    render(<LinkClosed />);
    expect(screen.getByText(/nicht mehr aktiv/i)).toBeInTheDocument();
    // grundunabhängig: nennt keinen konkreten Wegfall-Grund
    expect(screen.queryByText(/abgeschlossen|gelöscht|generiert/i)).toBeNull();
  });

  it("does not mention location transfer, so it fits view links too", () => {
    render(<LinkClosed />);
    expect(screen.queryByText(/Standort/i)).toBeNull();
  });
});
