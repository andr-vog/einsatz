import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  refuseToStartWithBrokenTraccar,
  refuseToStartWithoutTiles,
} from "./startup-checks";

let exit: ReturnType<typeof vi.spyOn>;
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("NODE_ENV", "production");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("refuseToStartWithoutTiles", () => {
  it("stops in production without a MapTiler key and logs why", () => {
    vi.stubEnv("MAPTILER_API_KEY", "");
    refuseToStartWithoutTiles();
    expect(exit).toHaveBeenCalledWith(1);
    expect(String(logged.mock.calls[0])).toMatch(/MAPTILER_API_KEY/);
  });

  it("starts in production with a MapTiler key", () => {
    vi.stubEnv("MAPTILER_API_KEY", "test-key");
    refuseToStartWithoutTiles();
    expect(exit).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
  });
});

describe("refuseToStartWithBrokenTraccar", () => {
  it("stops with half a Traccar configuration and logs why", () => {
    vi.stubEnv("TRACCAR_URL", "https://traccar.example");
    vi.stubEnv("TRACCAR_TOKEN", "");
    vi.stubEnv("TRACCAR_USER", "");
    vi.stubEnv("TRACCAR_PASSWORD", "");
    refuseToStartWithBrokenTraccar();
    expect(exit).toHaveBeenCalledWith(1);
    expect(String(logged.mock.calls[0])).toMatch(/TRACCAR_TOKEN/);
  });

  it("starts without any Traccar configuration", () => {
    for (const name of [
      "TRACCAR_URL",
      "TRACCAR_TOKEN",
      "TRACCAR_USER",
      "TRACCAR_PASSWORD",
    ]) {
      vi.stubEnv(name, "");
    }
    refuseToStartWithBrokenTraccar();
    expect(exit).not.toHaveBeenCalled();
  });
});
