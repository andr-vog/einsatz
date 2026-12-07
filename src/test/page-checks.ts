import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { LinkClosed } from "@/map/LinkClosed";
import { PatientSignedOut } from "@/patient-records/DevicePages";
import type { Role } from "@/server/auth/users";
import { RoomSignedOut } from "@/staging/RoomDevicePages";
import type { ActAs } from "./action-checks";

/**
 * Who calls the page, and `props`: what Next.js would pass the page.
 * `refuses`: the signed-in roles the page sends to the overview.
 */
type PageOptions<P> = {
  actAs: ActAs;
  props?: () => P;
  refuses?: Role[];
  /** The page is open to Helfer too (their own account). */
  forHelfer?: boolean;
};

/**
 * Registers tests that an anonymous caller is sent to the login,
 * Einsatzleiter mobil to its own page, Helfer to „Mein Dienst“ (unless
 * `forHelfer`) and each role in `refuses` to the overview.
 */
export function expectPageRequiresLogin<P>(
  page: (props: P) => unknown,
  options: PageOptions<P>,
): void {
  const { actAs, props, refuses = [], forHelfer = false } = options;
  describe("login required", () => {
    itSendsAnAnonymousCallerToTheLogin(page, options);

    it("sends Einsatzleiter mobil to its own page", async () => {
      await actAs("einsatzleiter_mobil");
      expect(await visit(page, props)).toEqual({ redirectTo: "/m" });
    });

    it("sends a Funktionskonto to its device page", async () => {
      await actAs("funktion");
      expect(await visit(page, props)).toEqual({ redirectTo: "/geraet" });
    });

    if (!forHelfer) {
      it("sends Helfer to Mein Dienst", async () => {
        await actAs("helfer");
        expect(await visit(page, props)).toEqual({ redirectTo: "/h" });
      });
    }

    for (const role of refuses) {
      it(`sends ${role} to the overview`, async () => {
        await actAs(role);
        expect(await visit(page, props)).toEqual({
          redirectTo: "/uebersicht",
        });
      });
    }
  });
}

/** Like {@link expectPageRequiresLogin}, refusing Führung and Mitarbeit. */
export function expectPageRequiresAdmin<P>(
  page: (props: P) => unknown,
  options: PageOptions<P>,
): void {
  expectPageRequiresLogin(page, {
    ...options,
    refuses: ["fuehrung", "mitarbeit"],
  });
}

/** Like {@link expectPageRequiresLogin}, refusing Mitarbeit: for Admin and Führung. */
export function expectPageRequiresLead<P>(
  page: (props: P) => unknown,
  options: PageOptions<P>,
): void {
  expectPageRequiresLogin(page, { ...options, refuses: ["mitarbeit"] });
}

/**
 * Registers tests for a page of the mobile view (`src/app/m/`), the phone
 * view of the Lage: an anonymous caller goes to the login, a Helfer without
 * an Einteilung in the Führung to „Mein Dienst“, and Einsatzleiter mobil,
 * Admin and Führung see it (Mitarbeit only what it is assigned to, which the
 * test file checks).
 */
export function expectPageForMobileView<P>(
  page: (props: P) => unknown,
  options: PageOptions<P>,
): void {
  const { actAs, props } = options;
  describe("mobile view", () => {
    itSendsAnAnonymousCallerToTheLogin(page, options);

    it("sends a Helfer without Führung to Mein Dienst", async () => {
      await actAs("helfer");
      expect(await visit(page, props)).toEqual({ redirectTo: "/h" });
    });

    it("sends a Funktionskonto to its device page", async () => {
      await actAs("funktion");
      expect(await visit(page, props)).toEqual({ redirectTo: "/geraet" });
    });

    for (const role of ["einsatzleiter_mobil", "admin", "fuehrung"] as const) {
      it(`shows ${role} the page`, async () => {
        await actAs(role);
        expect(await visit(page, props)).toBe("rendered");
      });
    }
  });
}

/**
 * Registers tests that the page belongs to Helfer alone („Mein Dienst“,
 * Spezifikation 24): an anonymous caller goes to the login, Einsatzleiter
 * mobil to its own page, every other role to the start page, and a Helfer
 * sees it.
 */
export function expectPageForHelfer<P>(
  page: (props: P) => unknown,
  options: PageOptions<P>,
): void {
  const { actAs, props } = options;
  describe("for Helfer only", () => {
    itSendsAnAnonymousCallerToTheLogin(page, options);

    it("sends Einsatzleiter mobil to its own page", async () => {
      await actAs("einsatzleiter_mobil");
      expect(await visit(page, props)).toEqual({ redirectTo: "/m" });
    });

    for (const role of ["admin", "fuehrung", "mitarbeit"] as const) {
      it(`sends ${role} to the start page`, async () => {
        await actAs(role);
        expect(await visit(page, props)).toEqual({ redirectTo: "/" });
      });
    }

    it("sends a Funktionskonto to its device page", async () => {
      await actAs("funktion");
      expect(await visit(page, props)).toEqual({ redirectTo: "/geraet" });
    });

    it("shows a Helfer the page", async () => {
      await actAs("helfer");
      expect(await visit(page, props)).toBe("rendered");
    });
  });
}

/**
 * Registers tests that the page is „Mein Dienst“ (Spezifikation 24): for
 * Helfer, Führung and Admin; an anonymous caller goes to the login,
 * Einsatzleiter mobil to its own page, a Funktionskonto to its device page
 * and Mitarbeit to the start page.
 */
export function expectPageForMyService<P>(
  page: (props: P) => unknown,
  options: PageOptions<P>,
): void {
  const { actAs, props } = options;
  describe("for Helfer, Führung and Admin", () => {
    itSendsAnAnonymousCallerToTheLogin(page, options);

    it("sends Einsatzleiter mobil to its own page", async () => {
      await actAs("einsatzleiter_mobil");
      expect(await visit(page, props)).toEqual({ redirectTo: "/m" });
    });

    it("sends mitarbeit to the start page", async () => {
      await actAs("mitarbeit");
      expect(await visit(page, props)).toEqual({ redirectTo: "/" });
    });

    it("sends a Funktionskonto to its device page", async () => {
      await actAs("funktion");
      expect(await visit(page, props)).toEqual({ redirectTo: "/geraet" });
    });

    for (const role of ["helfer", "fuehrung", "admin"] as const) {
      it(`shows ${role} the page`, async () => {
        await actAs(role);
        expect(await visit(page, props)).toBe("rendered");
      });
    }
  });
}

/**
 * Registers tests that the page belongs to Funktionskonten alone (the start
 * page of a device, Spezifikation 24): an anonymous caller goes to the login,
 * every other role to the start page, and a Funktionskonto sees it.
 */
export function expectPageForFunctionAccount<P>(
  page: (props: P) => unknown,
  options: PageOptions<P>,
): void {
  const { actAs, props } = options;
  describe("for Funktionskonten only", () => {
    itSendsAnAnonymousCallerToTheLogin(page, options);

    for (const role of [
      "admin",
      "fuehrung",
      "mitarbeit",
      "einsatzleiter_mobil",
      "helfer",
    ] as const) {
      it(`sends ${role} to the start page`, async () => {
        await actAs(role);
        expect(await visit(page, props)).toEqual({ redirectTo: "/" });
      });
    }

    it("shows a Funktionskonto the page", async () => {
      await actAs("funktion");
      expect(await visit(page, props)).toBe("rendered");
    });
  });
}

/**
 * Registers tests for a step of the login after the password (second factor,
 * setting it up): without a valid Vor-Anmeldung the caller goes back to the
 * login, with one (`withChallenge` sets it up) the page renders, and a
 * signed-in caller goes to the start page.
 */
export function expectPageRequiresLoginChallenge<P>(
  page: (props: P) => unknown,
  options: PageOptions<P> & { withChallenge: () => Promise<void> },
): void {
  const { actAs, props, withChallenge } = options;
  describe("Vor-Anmeldung required", () => {
    it("sends a caller without a Vor-Anmeldung to the login", async () => {
      await actAs("anonymous");
      expect(await visit(page, props)).toEqual({ redirectTo: "/login" });
    });

    it("shows the page with a valid Vor-Anmeldung", async () => {
      await actAs("anonymous");
      await withChallenge();
      expect(await visit(page, props)).toBe("rendered");
    });

    it("sends a signed-in caller to the start page", async () => {
      await actAs("fuehrung");
      expect(await visit(page, props)).toEqual({
        redirectTo: "/",
      });
    });
  });
}

/**
 * Registers a test that a token which is no valid link gets the closure page,
 * and with it no Rahmeneinsatz data.
 */
export function expectPageRequiresToken(
  page: (props: { params: Promise<{ token: string }> }) => unknown,
): void {
  describe("valid token required", () => {
    it("shows only the closure page for a token that is no link", async () => {
      const shown = await page({
        params: Promise.resolve({ token: "no-such-link" }),
      });
      expect(shown).toEqual(createElement(LinkClosed));
    });
  });
}

/**
 * Registers a test that a page of the Raumgerät (`src/app/raum/`) shows only
 * the signed-out page to a caller without a signed-in Raumgerät, whatever
 * user session it has.
 */
export function expectPageRequiresRoomDevice(
  page: () => unknown,
  options: { signOut: () => Promise<void> },
): void {
  describe("Raumgerät required", () => {
    it("shows only the signed-out page without a Raumgerät", async () => {
      await options.signOut();
      expect(await page()).toEqual(createElement(RoomSignedOut));
    });
  });
}

/**
 * Registers a test that a page of the UHS- or Helfergerät
 * (`src/app/patienten/`) shows only the signed-out page to a caller without
 * a signed-in device, whatever user session it has.
 */
export function expectPageRequiresPatientDevice<P>(
  page: (props: P) => unknown,
  options: { signOut: () => Promise<void>; props?: () => P },
): void {
  describe("UHS- oder Helfergerät required", () => {
    it("shows only the signed-out page without a device", async () => {
      await options.signOut();
      expect(await page(options.props?.() as P)).toEqual(
        createElement(PatientSignedOut),
      );
    });
  });
}

/**
 * Declares the page public: registers a test that an anonymous caller is not
 * sent to the login. The page may render, or redirect elsewhere. `actAs` is
 * needed only by a page that looks at the session.
 */
export function expectPublicPage<P>(
  page: (props: P) => unknown,
  options: Partial<PageOptions<P>> = {},
): void {
  const { actAs, props } = options;
  describe("public", () => {
    it("does not send an anonymous caller to the login", async () => {
      await actAs?.("anonymous");
      expect(await visit(page, props)).not.toEqual({ redirectTo: "/login" });
    });
  });
}

function itSendsAnAnonymousCallerToTheLogin<P>(
  page: (props: P) => unknown,
  { actAs, props }: PageOptions<P>,
): void {
  it("sends an anonymous caller to the login", async () => {
    await actAs("anonymous");
    expect(await visit(page, props)).toEqual({ redirectTo: "/login" });
  });
}

/**
 * Calls the page and says where it redirected to, or that it rendered. The
 * test file mocks `redirect` to throw `{ redirectTo }`; any other error is
 * the page failing, and fails the test.
 */
async function visit<P>(
  page: (props: P) => unknown,
  props: (() => P) | undefined,
): Promise<{ redirectTo: string } | "rendered"> {
  try {
    await page(props?.() as P);
    return "rendered";
  } catch (error) {
    const redirectTo = (error as { redirectTo?: unknown }).redirectTo;
    if (typeof redirectTo !== "string") throw error;
    return { redirectTo };
  }
}
