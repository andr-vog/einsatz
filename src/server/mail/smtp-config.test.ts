import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetServiceKeys } from "@/server/settings/service-keys";
import {
  isMailAddress,
  mailAvailable,
  mailProblem,
  smtpConfig,
  smtpFromProblem,
  smtpHostProblem,
  smtpPortProblem,
} from "./smtp-config";

const NAMES = [
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASSWORD",
  "SMTP_FROM",
] as const;

function stub(values: Partial<Record<(typeof NAMES)[number], string>>) {
  for (const name of NAMES) vi.stubEnv(name, values[name] ?? "");
}

afterEach(() => {
  vi.unstubAllEnvs();
  forgetServiceKeys();
});

describe("smtpConfig", () => {
  it("is off without any setting", () => {
    stub({});
    expect(smtpConfig()).toBeNull();
    expect(mailAvailable()).toBe(false);
    expect(mailProblem()).toBeNull();
  });

  it("uses STARTTLS on port 587 by default", () => {
    stub({
      SMTP_HOST: "mail.example.org",
      SMTP_USER: "lage",
      SMTP_PASSWORD: "geheim",
      SMTP_FROM: "lage@example.org",
    });
    expect(smtpConfig()).toEqual({
      host: "mail.example.org",
      port: 587,
      secure: false,
      auth: { user: "lage", pass: "geheim" },
      from: "lage@example.org",
    });
    expect(mailAvailable()).toBe(true);
  });

  it("uses TLS from the start on port 465 and works without login", () => {
    stub({
      SMTP_HOST: "mail.example.org",
      SMTP_PORT: "465",
      SMTP_FROM: "Lageführung <lage@example.org>",
    });
    expect(smtpConfig()).toMatchObject({ port: 465, secure: true, auth: null });
  });

  it.each([
    ["2465", true],
    ["2587", false],
  ])(
    "uses TLS from the start on the fallback port %s only if it is 2465 (Scaleway behind Hetzner)",
    (port, secure) => {
      stub({
        SMTP_HOST: "smtp.tem.scaleway.com",
        SMTP_PORT: port,
        SMTP_FROM: "lage@example.org",
      });
      expect(smtpConfig()).toMatchObject({ port: Number(port), secure });
    },
  );

  it.each([
    [{ SMTP_FROM: "lage@example.org" }, "SMTP_HOST fehlt."],
    [{ SMTP_HOST: "mail.example.org" }, "SMTP_FROM (Absender) fehlt."],
    [
      {
        SMTP_HOST: "mail.example.org",
        SMTP_FROM: "lage@example.org",
        SMTP_USER: "lage",
      },
      "SMTP_USER ist gesetzt, SMTP_PASSWORD fehlt.",
    ],
    [
      {
        SMTP_HOST: "mail.example.org",
        SMTP_FROM: "lage@example.org",
        SMTP_PASSWORD: "geheim",
      },
      "SMTP_PASSWORD ist gesetzt, SMTP_USER fehlt.",
    ],
    [
      {
        SMTP_HOST: "smtp://mail.example.org",
        SMTP_FROM: "lage@example.org",
      },
      "SMTP_HOST ist nur der Name",
    ],
    [
      {
        SMTP_HOST: "mail.example.org",
        SMTP_PORT: "abc",
        SMTP_FROM: "lage@example.org",
      },
      "SMTP_PORT ist eine Zahl",
    ],
  ])(
    "refuses half a configuration %#, and admins learn why",
    (values, message) => {
      stub(values);
      expect(() => smtpConfig()).toThrow(message);
      expect(mailAvailable()).toBe(false);
      expect(mailProblem()).toContain(message);
      expect(mailProblem()).not.toContain("geheim");
    },
  );
});

describe("checks of single settings", () => {
  it("takes a host name, a port and a sender", () => {
    expect(smtpHostProblem("mail.example.org")).toBeNull();
    expect(smtpHostProblem("mail.example.org:587")).not.toBeNull();
    expect(smtpPortProblem("587")).toBeNull();
    expect(smtpPortProblem("0")).not.toBeNull();
    expect(smtpPortProblem("70000")).not.toBeNull();
    expect(smtpFromProblem("lage@example.org")).toBeNull();
    expect(smtpFromProblem("DRK Lageführung <lage@example.org>")).toBeNull();
    expect(smtpFromProblem("lage")).not.toBeNull();
    expect(
      smtpFromProblem("a@example.org\r\nBcc: b@example.org"),
    ).not.toBeNull();
  });

  it("takes only plain addresses as recipients", () => {
    expect(isMailAddress("leitung@drk-ludwigsburg.de")).toBe(true);
    expect(isMailAddress("a.b+c@sub.example.org")).toBe(true);
    for (const bad of [
      "leitung",
      "@example.org",
      "a@example",
      "a b@example.org",
      "a@example.org,b@example.org",
      "Anna <a@example.org>",
      "a@example.org\nBcc: b@example.org",
      `${"a".repeat(250)}@example.org`,
    ]) {
      expect(isMailAddress(bad), bad).toBe(false);
    }
  });
});
