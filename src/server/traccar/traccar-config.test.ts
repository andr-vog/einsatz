import { afterEach, describe, expect, it, vi } from "vitest";
import { traccarConfig } from "./traccar-config";

afterEach(() => {
  vi.unstubAllEnvs();
});

function stub(env: Record<string, string>) {
  for (const name of [
    "TRACCAR_URL",
    "TRACCAR_TOKEN",
    "TRACCAR_USER",
    "TRACCAR_PASSWORD",
  ]) {
    vi.stubEnv(name, env[name] ?? "");
  }
}

describe("traccarConfig", () => {
  it("is off without TRACCAR_URL", () => {
    stub({});
    expect(traccarConfig()).toBeNull();
  });

  it("takes a token", () => {
    stub({ TRACCAR_URL: "https://traccar.example/", TRACCAR_TOKEN: "t0k" });
    expect(traccarConfig()).toEqual({
      url: "https://traccar.example",
      credentials: { token: "t0k" },
    });
  });

  it("takes a user with password", () => {
    stub({
      TRACCAR_URL: "http://traccar:8082",
      TRACCAR_USER: "lagefuehrung",
      TRACCAR_PASSWORD: "geheim",
    });
    expect(traccarConfig()).toEqual({
      url: "http://traccar:8082",
      credentials: { user: "lagefuehrung", password: "geheim" },
    });
  });

  it.each([
    [{ TRACCAR_URL: "https://traccar.example" }, /TRACCAR_TOKEN/],
    [
      { TRACCAR_URL: "https://traccar.example", TRACCAR_USER: "u" },
      /TRACCAR_PASSWORD/,
    ],
    [{ TRACCAR_URL: "ftp://traccar.example", TRACCAR_TOKEN: "t" }, /http/],
    [{ TRACCAR_URL: "kein url", TRACCAR_TOKEN: "t" }, /TRACCAR_URL/],
    [{ TRACCAR_TOKEN: "t" }, /TRACCAR_URL/],
  ])("refuses an incomplete configuration %o", (env, message) => {
    stub(env);
    expect(() => traccarConfig()).toThrow(message);
  });
});
