import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@/test/render";
import { SessionEndReload } from "./SessionEndReload";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2026-10-01T08:00:00Z"));
});

afterEach(() => vi.useRealTimers());

describe("SessionEndReload", () => {
  it("reloads the page once the session has ended, so nothing stays on screen", () => {
    const reload = vi.fn();
    render(
      <SessionEndReload
        endsAt={new Date("2026-10-01T09:00:00Z")}
        reload={reload}
      />,
    );

    vi.advanceTimersByTime(60 * 60_000);
    expect(reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("reloads a page the browser brings back from its back-forward cache", () => {
    const reload = vi.fn();
    render(<SessionEndReload endsAt={null} reload={reload} />);

    window.dispatchEvent(
      Object.assign(new Event("pageshow"), { persisted: false }),
    );
    expect(reload).not.toHaveBeenCalled();
    window.dispatchEvent(
      Object.assign(new Event("pageshow"), { persisted: true }),
    );
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
