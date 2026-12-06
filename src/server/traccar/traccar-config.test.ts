import { afterEach, describe, expect, it, vi } from "vitest";
import {
  forgetServiceKeys,
  setServiceKey,
} from "@/server/settings/service-keys";
import { freshDb } from "@/test/db";
import {
  plainTraccarWarning,
  traccarConfig,
  traccarUrlProblem,
} from "./traccar-config";

afterEach(() => {
  vi.unstubAllEnvs();
  forgetServiceKeys();
});

function stub(env: Record<string, string>) {
  for (const name of [
    "TRACCAR_URL",
    "TRACCAR_TOKEN",
    "TRACCAR_USER",
    "TRACCAR_PASSWORD",
    "TRACCAR_ALLOW_HTTP",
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

  it.each([
    ["credentials", "https://admin:geheim@traccar.example", "geheim"],
    ["a query", "https://traccar.example/?token=geheim", "geheim"],
  ])(
    "refuses a TRACCAR_URL with %s, without repeating it",
    (_, url, secret) => {
      stub({ TRACCAR_URL: url, TRACCAR_TOKEN: "t" });
      expect(() => traccarConfig()).toThrow(/TRACCAR_URL/);
      expect(() => traccarConfig()).not.toThrow(new RegExp(secret));
    },
  );

  it("does not repeat an invalid TRACCAR_URL, which may hold a secret", () => {
    stub({ TRACCAR_URL: "geheim token", TRACCAR_TOKEN: "t" });
    expect(() => traccarConfig()).not.toThrow(/geheim/);
  });
});

describe("traccarConfig from the Einstellungen", () => {
  it("takes what the admin stored, and the environment first", async () => {
    stub({});
    const db = await freshDb();
    await setServiceKey(db, "TRACCAR_URL", "https://admin.example", "chef");
    await setServiceKey(db, "TRACCAR_TOKEN", "admin-token", "chef");
    expect(traccarConfig()).toEqual({
      url: "https://admin.example",
      credentials: { token: "admin-token" },
    });
    stub({ TRACCAR_URL: "https://env.example" });
    expect(traccarConfig()).toEqual({
      url: "https://env.example",
      credentials: { token: "admin-token" },
    });
  });
});

describe("traccarUrlProblem", () => {
  it("accepts a plain base URL and names what is wrong otherwise", () => {
    stub({});
    expect(traccarUrlProblem("https://traccar.example/")).toBeNull();
    expect(traccarUrlProblem("ftp://traccar.example")).toBe(
      "TRACCAR_URL muss mit http:// oder https:// beginnen.",
    );
    expect(traccarUrlProblem("https://traccar.example/?token=x")).toMatch(
      /nur die Basis-URL/,
    );
  });
});

describe("traccarConfig over http://", () => {
  it("refuses http:// in production without TRACCAR_ALLOW_HTTP, without repeating the URL", () => {
    vi.stubEnv("NODE_ENV", "production");
    stub({ TRACCAR_URL: "http://traccar:8082", TRACCAR_TOKEN: "t" });
    expect(() => traccarConfig()).toThrow(/TRACCAR_ALLOW_HTTP=true/);
    expect(() => traccarConfig()).not.toThrow(/traccar:8082/);
  });

  it("takes http:// in production once TRACCAR_ALLOW_HTTP is true", () => {
    vi.stubEnv("NODE_ENV", "production");
    stub({ TRACCAR_URL: "http://traccar:8082", TRACCAR_TOKEN: "t" });
    vi.stubEnv("TRACCAR_ALLOW_HTTP", "true");
    expect(traccarConfig()?.url).toBe("http://traccar:8082");
  });
});

describe("plainTraccarWarning", () => {
  it("warns about http://, which sends token and positions in the clear", () => {
    expect(
      plainTraccarWarning({
        url: "http://traccar:8082",
        credentials: { token: "t" },
      }),
    ).toMatch(/https:\/\//);
  });

  it("is quiet for https://", () => {
    expect(
      plainTraccarWarning({
        url: "https://traccar.example",
        credentials: { token: "t" },
      }),
    ).toBeNull();
  });
});
