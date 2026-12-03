import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkPasskeySettings,
  checkProxySettings,
  refuseToStartWithoutAuthKey,
  refuseToStartWithoutTiles,
  warnWithoutWhat3Words,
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

describe("refuseToStartWithoutAuthKey", () => {
  it("stops in production without AUTH_ENCRYPTION_KEY and logs why", () => {
    vi.stubEnv("AUTH_ENCRYPTION_KEY", "");
    refuseToStartWithoutAuthKey();
    expect(exit).toHaveBeenCalledWith(1);
    expect(String(logged.mock.calls[0])).toMatch(/AUTH_ENCRYPTION_KEY/);
  });

  it("stops with a key of the wrong length", () => {
    vi.stubEnv("AUTH_ENCRYPTION_KEY", "kurz");
    refuseToStartWithoutAuthKey();
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("starts in production with a key of 32 bytes", () => {
    vi.stubEnv("AUTH_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
    refuseToStartWithoutAuthKey();
    expect(exit).not.toHaveBeenCalled();
  });
});

describe("checkPasskeySettings", () => {
  it("starts without WEBAUTHN_RP_ID and warns that passkeys stay off", () => {
    vi.stubEnv("WEBAUTHN_RP_ID", "");
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    checkPasskeySettings();
    expect(exit).not.toHaveBeenCalled();
    expect(String(warned.mock.calls[0])).toMatch(/Passkey ist aus/);
  });

  it("stops on an origin outside the RP ID and logs why", () => {
    vi.stubEnv("WEBAUTHN_RP_ID", "einsatz.example.org");
    vi.stubEnv("WEBAUTHN_ORIGINS", "https://other.example.org");
    checkPasskeySettings();
    expect(exit).toHaveBeenCalledWith(1);
    expect(String(logged.mock.calls[0])).toMatch(/WEBAUTHN_ORIGINS/);
  });

  it("starts quietly with a valid RP ID", () => {
    vi.stubEnv("WEBAUTHN_RP_ID", "einsatz.example.org");
    vi.stubEnv("WEBAUTHN_ORIGINS", "");
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    checkPasskeySettings();
    expect(exit).not.toHaveBeenCalled();
    expect(warned).not.toHaveBeenCalled();
  });
});

describe("warnWithoutWhat3Words", () => {
  it("starts without W3W_API_KEY and warns that What3Words stays off", () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("W3W_API_KEY", "");
    warnWithoutWhat3Words();
    expect(exit).not.toHaveBeenCalled();
    expect(String(warned.mock.calls[0])).toMatch(/W3W_API_KEY/);
  });

  it("says nothing with a key, so the key is never logged", () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("W3W_API_KEY", "SECRET42");
    warnWithoutWhat3Words();
    expect(warned).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
  });
});

describe("checkProxySettings", () => {
  it("starts with the default of one proxy", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "");
    checkProxySettings();
    expect(exit).not.toHaveBeenCalled();
  });

  it("stops on a malformed TRUSTED_PROXY_HOPS and logs why", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "zwei");
    checkProxySettings();
    expect(exit).toHaveBeenCalledWith(1);
    expect(String(logged.mock.calls[0])).toMatch(/TRUSTED_PROXY_HOPS/);
  });
});
