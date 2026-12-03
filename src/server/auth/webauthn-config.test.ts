import { describe, expect, it } from "vitest";
import { webauthnConfig } from "./webauthn-config";

describe("webauthnConfig", () => {
  it("uses the dev server on localhost outside production", () => {
    expect(webauthnConfig({ NODE_ENV: "development" })).toEqual({
      rpId: "localhost",
      rpName: expect.any(String),
      origins: ["http://localhost:3000"],
    });
  });

  it("switches passkeys off in production without an RP ID", () => {
    expect(webauthnConfig({ NODE_ENV: "production" })).toBeNull();
  });

  it("defaults the origin to https on the RP ID", () => {
    expect(
      webauthnConfig({
        NODE_ENV: "production",
        WEBAUTHN_RP_ID: "einsatz.example.org",
      }),
    ).toMatchObject({
      rpId: "einsatz.example.org",
      origins: ["https://einsatz.example.org"],
    });
  });

  it("takes several origins, such as a tunnel and a gateway domain", () => {
    expect(
      webauthnConfig({
        WEBAUTHN_RP_ID: "example.org",
        WEBAUTHN_ORIGINS:
          "https://einsatz.example.org, https://gw.example.org:8443",
      })?.origins,
    ).toEqual(["https://einsatz.example.org", "https://gw.example.org:8443"]);
  });

  it.each(["https://example.org", "example.org:443"])(
    "refuses the RP ID %s",
    (rpId) => {
      expect(() => webauthnConfig({ WEBAUTHN_RP_ID: rpId })).toThrow(
        /WEBAUTHN_RP_ID/,
      );
    },
  );

  it.each([
    "https://other.org",
    "https://notexample.org",
    "https://einsatz.example.org/login",
    "einsatz.example.org",
  ])("refuses the origin %s outside the RP ID", (origin) => {
    expect(() =>
      webauthnConfig({
        WEBAUTHN_RP_ID: "example.org",
        WEBAUTHN_ORIGINS: origin,
      }),
    ).toThrow(/WEBAUTHN_ORIGINS/);
  });
});
