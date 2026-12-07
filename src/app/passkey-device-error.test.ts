import { describe, expect, it } from "vitest";
import {
  ALREADY_ON_DEVICE,
  DEVICE_CANNOT_CREATE,
  NO_PASSKEY_CHOSEN,
  PASSKEY_QUERY_FAILED,
  PASSWORD_MANAGER_HINT,
  passkeyLoginError,
  passkeyRegistrationError,
  WRONG_ADDRESS,
} from "./passkey-device-error";

/** Wie `@simplewebauthn/browser` wirft: der Name des DOMException bleibt. */
const thrown = (name: string) =>
  Object.assign(new Error("vom Gerät"), { name });

const REFUSED = "Das Gerät hat keinen Passkey angelegt.";

describe("passkeyLoginError", () => {
  it("points to the password manager when no passkey was chosen", () => {
    const message = passkeyLoginError(thrown("NotAllowedError"));
    expect(message).toBe(NO_PASSKEY_CHOSEN);
    expect(message).toContain(PASSWORD_MANAGER_HINT);
    expect(message).toContain("Nutzername und Passwort");
  });

  it("names the address when the passkey does not belong to it", () => {
    expect(passkeyLoginError(thrown("SecurityError"))).toBe(WRONG_ADDRESS);
  });

  it("says nothing when a newer request replaced this one", () => {
    expect(passkeyLoginError(thrown("AbortError"))).toBeNull();
  });

  it("falls back to a general message for anything else", () => {
    expect(passkeyLoginError(thrown("UnknownError"))).toBe(
      PASSKEY_QUERY_FAILED,
    );
    expect(passkeyLoginError("kaputt")).toBe(PASSKEY_QUERY_FAILED);
  });
});

describe("passkeyRegistrationError", () => {
  it("adds the password manager hint to a refusal", () => {
    expect(passkeyRegistrationError(thrown("NotAllowedError"), REFUSED)).toBe(
      `${REFUSED} ${PASSWORD_MANAGER_HINT}`,
    );
  });

  it("says when the device already holds a passkey for the account", () => {
    expect(passkeyRegistrationError(thrown("InvalidStateError"), REFUSED)).toBe(
      ALREADY_ON_DEVICE,
    );
  });

  it("says when the device cannot make a fitting passkey", () => {
    for (const name of ["NotSupportedError", "ConstraintError"]) {
      expect(passkeyRegistrationError(thrown(name), REFUSED)).toBe(
        DEVICE_CANNOT_CREATE,
      );
    }
  });

  it("names the address when the passkey does not belong to it", () => {
    expect(passkeyRegistrationError(thrown("SecurityError"), REFUSED)).toBe(
      WRONG_ADDRESS,
    );
  });

  it("says nothing when a newer request replaced this one", () => {
    expect(passkeyRegistrationError(thrown("AbortError"), REFUSED)).toBeNull();
  });

  it("uses the refusal for anything else", () => {
    expect(passkeyRegistrationError(thrown("UnknownError"), REFUSED)).toBe(
      REFUSED,
    );
  });
});
