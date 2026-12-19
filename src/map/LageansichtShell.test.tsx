import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/app/action-result";
import { buttonColor } from "@/test/button-color";
import { clickModalCloseButton } from "@/test/modal-close-button";
import { clickModalOverlay } from "@/test/modal-overlay";
import { act, render, screen, waitFor, within } from "@/test/render";
import { stubVisualViewport } from "@/test/visual-viewport";
import { LageansichtShell } from "./LageansichtShell";
import { viewLinkItem } from "./ViewLinkPanel.fixtures";

const CONNECTION_LOST_LABEL =
  "Verbindung getrennt – wird automatisch wiederhergestellt";

const HEADER_TEST_IDS = ["desktop-header", "mobile-header"] as const;
type HeaderTestId = (typeof HEADER_TEST_IDS)[number];

type ShellProps = Omit<ComponentProps<typeof LageansichtShell>, "children">;

const baseProps = {
  frameOperationName: "Hochwasser",
  status: "active",
  viewLinks: [],
  onCreateViewLink: async (): Promise<ActionResult> => ({}),
  onRevokeViewLink: async (): Promise<ActionResult> => ({}),
  frameOperationLog: [],
  onSetDefaultView: async (): Promise<ActionResult> => ({}),
  setDefaultViewDisabled: false,
  canShare: true,
} satisfies ShellProps;

const shell = (over: Partial<ShellProps> = {}) => (
  <LageansichtShell {...baseProps} {...over}>
    <div>Karte</div>
  </LageansichtShell>
);

const renderShell = (over: Partial<ShellProps> = {}) => render(shell(over));

const header = (testId: HeaderTestId) => within(screen.getByTestId(testId));

const openMenu = (testId: HeaderTestId) =>
  userEvent.click(header(testId).getByRole("button", { name: "Menü" }));

async function chooseFromMenu(entry: string, testId: HeaderTestId) {
  await openMenu(testId);
  await userEvent.click(await screen.findByRole("menuitem", { name: entry }));
}

/**
 * Gibt Mantines AppShell die Höhe der Leiste an die Hauptansicht zurück?
 * jsdom rechnet kein Layout; sichtbar ist das nur an der CSS-Variable, die
 * AppShell in ihr Inline-Stylesheet schreibt.
 */
const footerOffsetReleased = () =>
  [...document.querySelectorAll("style")].some((style) =>
    style.textContent?.includes("--app-shell-footer-offset:0px !important"),
  );

describe("LageansichtShell", () => {
  it("shows the frame operation name and the map content", () => {
    renderShell();
    expect(
      header("desktop-header").getByRole("heading", { name: "Hochwasser" }),
    ).toBeInTheDocument();
    expect(header("desktop-header").getByText("aktiv")).toBeInTheDocument();
    expect(screen.getByText("Karte")).toBeInTheDocument();
  });

  it("shows the number of the Rahmeneinsatz before its name", () => {
    renderShell({ frameOperationNumber: "2026-014" });
    expect(header("desktop-header").getByText("2026-014")).toBeInTheDocument();
  });

  it("marks an exercise in both headers", () => {
    renderShell({ exercise: true });
    for (const id of ["desktop-header", "mobile-header"] as const) {
      expect(header(id).getByText("Übung")).toBeInTheDocument();
    }
  });

  it("marks nothing for a real Rahmeneinsatz", () => {
    renderShell();
    expect(screen.queryByText("Übung")).toBeNull();
  });

  it("puts the help into both headers", () => {
    renderShell({ help: <button type="button">Kurzhilfe</button> });
    for (const id of ["desktop-header", "mobile-header"] as const) {
      expect(
        header(id).getByRole("button", { name: "Kurzhilfe" }),
      ).toBeInTheDocument();
    }
  });

  it("shows the navigation only in the phone bar, not in a left bar", () => {
    renderShell({ navigation: <div>Leiste</div> });
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(
      within(screen.getByRole("contentinfo")).getByText("Leiste"),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Leiste")).toHaveLength(1);
  });

  describe("while the on-screen keyboard is open", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("hides the phone bar, even with the field still focused", () => {
      const viewport = stubVisualViewport(window.innerHeight);
      render(
        <LageansichtShell {...baseProps} navigation={<div>Leiste</div>}>
          <textarea aria-label="Neuer Eintrag" />
        </LageansichtShell>,
      );
      const phoneBar = () => screen.queryByRole("contentinfo");
      expect(phoneBar()).toHaveTextContent("Leiste");

      screen.getByLabelText("Neuer Eintrag").focus();
      act(() => viewport.resizeTo(window.innerHeight - 300));
      expect(phoneBar()).toBeNull();
      expect(footerOffsetReleased()).toBe(true);

      act(() => viewport.resizeTo(window.innerHeight));
      expect(screen.getByLabelText("Neuer Eintrag")).toHaveFocus();
      expect(phoneBar()).toHaveTextContent("Leiste");
      expect(footerOffsetReleased()).toBe(false);
    });
  });

  it("carries no Rahmeneinsatz lifecycle actions in the header (they live in the overview)", () => {
    renderShell();
    expect(
      screen.queryByRole("button", { name: /Rahmeneinsatz-Aktionen/ }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: /Abschließen/ })).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Rahmeneinsatz löschen/ }),
    ).toBeNull();
  });

  it("shows the status on both header sizes", () => {
    renderShell();
    for (const testId of HEADER_TEST_IDS) {
      expect(header(testId).getByText("aktiv")).toBeInTheDocument();
    }
  });

  describe("in Vorbereitung", () => {
    it("shows the status clearly on both header sizes, with the geplanter Beginn on the desktop", () => {
      renderShell({
        status: "planned",
        plannedStart: "2026-12-05T07:00:00.000Z",
      });
      for (const testId of HEADER_TEST_IDS) {
        expect(header(testId).getByText("in Vorbereitung")).toBeInTheDocument();
      }
      expect(
        header("desktop-header").getByText("Beginn Sa., 05.12.2026, 08:00"),
      ).toBeInTheDocument();
    });

    it.each(HEADER_TEST_IDS)(
      "opens the Dienst from the ⋮ menu in the %s, after confirming",
      async (testId) => {
        const onOpenService = vi.fn(async (): Promise<ActionResult> => ({}));
        renderShell({ status: "planned", onOpenService });

        await chooseFromMenu("Dienst eröffnen", testId);
        const dialog = await screen.findByRole("dialog", {
          name: "Dienst „Hochwasser“ eröffnen",
        });
        expect(onOpenService).not.toHaveBeenCalled();
        await userEvent.click(
          within(dialog).getByRole("button", { name: "Dienst eröffnen" }),
        );
        expect(onOpenService).toHaveBeenCalledTimes(1);
      },
    );

    it("changes the geplanter Beginn from the ⋮ menu", async () => {
      const onChangePlannedStart = vi.fn(
        async (_: string): Promise<ActionResult> => ({}),
      );
      renderShell({
        status: "planned",
        plannedStart: "2026-12-05T07:00:00.000Z",
        onChangePlannedStart,
      });

      await chooseFromMenu("Geplanten Beginn ändern", "desktop-header");
      const dialog = await screen.findByRole("dialog", {
        name: "Geplanten Beginn ändern",
      });
      expect(within(dialog).getByLabelText("Geplanter Beginn")).toHaveValue(
        "2026-12-05T08:00",
      );
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Leeren" }),
      );
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Speichern" }),
      );
      expect(onChangePlannedStart).toHaveBeenCalledWith("");
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("offers no change of the geplanter Beginn once the Dienst is open", async () => {
      renderShell({ status: "active", onChangePlannedStart: vi.fn() });
      await openMenu("desktop-header");
      await screen.findAllByRole("menuitem");
      expect(
        screen.queryByRole("menuitem", { name: "Geplanten Beginn ändern" }),
      ).toBeNull();
    });

    it("offers no „Dienst eröffnen“ unless told how (Führungsassistenz)", async () => {
      renderShell({ status: "planned" });
      await openMenu("desktop-header");
      await screen.findAllByRole("menuitem");
      expect(
        screen.queryByRole("menuitem", { name: "Dienst eröffnen" }),
      ).toBeNull();
    });
  });

  describe("in an Einzeleinsatz", () => {
    it("says so beside the status on both header sizes", () => {
      renderShell({ single: true });
      for (const testId of HEADER_TEST_IDS) {
        expect(header(testId).getByText("Einzeleinsatz")).toBeInTheDocument();
      }
    });

    it("expands it to a Rahmeneinsatz from the ⋮ menu, after confirming", async () => {
      const onExpand = vi.fn(async (): Promise<ActionResult> => ({}));
      renderShell({ single: true, onExpand });

      await chooseFromMenu("Zum Rahmeneinsatz erweitern", "mobile-header");
      const dialog = await screen.findByRole("dialog", {
        name: "Zum Rahmeneinsatz erweitern",
      });
      expect(dialog).toHaveTextContent("Nicht umkehrbar");
      expect(onExpand).not.toHaveBeenCalled();
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Erweitern" }),
      );
      expect(onExpand).toHaveBeenCalledTimes(1);
    });

    it("offers no expansion unless told how (Führungsassistenz)", async () => {
      renderShell({ single: true });
      await openMenu("desktop-header");
      await screen.findAllByRole("menuitem");
      expect(
        screen.queryByRole("menuitem", { name: "Zum Rahmeneinsatz erweitern" }),
      ).toBeNull();
    });
  });

  it("marks a Rahmeneinsatz that was nicht durchgeführt", () => {
    renderShell({ status: "closed", notConducted: true });
    expect(
      header("desktop-header").getByText("nicht durchgeführt"),
    ).toBeInTheDocument();
  });

  it("exposes the frame operation name as a heading on the phone header too", () => {
    renderShell();
    expect(
      header("mobile-header").getByRole("heading", { name: "Hochwasser" }),
    ).toBeInTheDocument();
  });

  it("shows the full frame operation name in a popover when the truncated name is tapped", async () => {
    const longName =
      "Cyclassics 2026 – Einsatzabschnitt 4 Nord an der langen Chaussee";
    renderShell({ frameOperationName: longName });
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: longName }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(longName)).toBeInTheDocument();
  });

  describe.each(HEADER_TEST_IDS)("the ⋮ menu in the %s", (testId) => {
    it("is the header's only menu and lists its entries in order", async () => {
      renderShell();
      expect(
        header(testId).getAllByRole("button", { name: "Menü" }),
      ).toHaveLength(1);
      await openMenu(testId);
      expect(
        (await screen.findAllByRole("menuitem")).map(
          (item) => item.textContent,
        ),
      ).toEqual([
        "Teilen",
        "Standard-Ausschnitt festlegen",
        "Technisches Protokoll",
        "Zur allgemeinen Lagekarte",
        "Zur Lageführung",
        "Automatisch",
        "Hell",
        "Dunkel",
      ]);
    });

    it("leaves out Teilen unless told the caller may share", async () => {
      render(
        <LageansichtShell {...baseProps} canShare={undefined}>
          <div>Karte</div>
        </LageansichtShell>,
      );
      await openMenu(testId);
      expect(
        (await screen.findAllByRole("menuitem")).map((i) => i.textContent),
      ).not.toContain("Teilen");
    });

    it("leaves out Teilen and offers no Mitarbeit dialog any more", async () => {
      renderShell({ canShare: false });
      await openMenu(testId);
      expect(
        (await screen.findAllByRole("menuitem")).map(
          (item) => item.textContent,
        ),
      ).toEqual([
        "Standard-Ausschnitt festlegen",
        "Technisches Protokoll",
        "Zur allgemeinen Lagekarte",
        "Zur Lageführung",
        "Automatisch",
        "Hell",
        "Dunkel",
      ]);
    });

    it("offers Admin and Führung the Helfer-Registrierung", async () => {
      renderShell({
        registration: {
          code: "abc",
          pending: [],
          present: [],
          onCreate: vi.fn(async () => ({})),
          onRevoke: vi.fn(async () => ({})),
          onResolve: vi.fn(async () => ({})),
        },
      });
      await openMenu(testId);
      await userEvent.click(
        await screen.findByRole("menuitem", { name: "Helfer-Registrierung" }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Helfer-Registrierung",
      });
      expect(
        within(dialog).getByRole("img", { name: "Registrierungs-QR" }),
      ).toBeInTheDocument();
    });

    it("leaves out Technisches Protokoll for a Führungsassistenz", async () => {
      renderShell({ canShare: false, frameOperationLog: null });
      await openMenu(testId);
      expect(
        (await screen.findAllByRole("menuitem")).map((i) => i.textContent),
      ).not.toContain("Technisches Protokoll");
    });

    it("opens Teilen, showing the given view links", async () => {
      renderShell({
        viewLinks: [
          viewLinkItem({ id: "1", label: "Leitstelle", token: "tok-a" }),
        ],
      });
      expect(screen.queryByLabelText(/Bezeichnung/i)).toBeNull();
      await chooseFromMenu("Teilen", testId);
      const dialog = await screen.findByRole("dialog", {
        name: "Ansichtslinks teilen",
      });
      expect(within(dialog).getByText("Leitstelle")).toBeInTheDocument();
    });

    it("opens the technisches Einsatzprotokoll, read only", async () => {
      renderShell({
        frameOperationLog: [
          {
            id: "1",
            occurredAt: "2026-07-01T08:15:30Z",
            actor: "anna",
            text: "Traccar-Gerät zugeordnet",
          },
        ],
      });
      await chooseFromMenu("Technisches Protokoll", testId);
      const dialog = await screen.findByRole("dialog", {
        name: "Technisches Einsatzprotokoll",
      });
      expect(
        within(dialog).getByText("Traccar-Gerät zugeordnet"),
      ).toBeInTheDocument();
    });

    it("leads to the Lagekarte without Rahmeneinsatz", async () => {
      renderShell();
      await openMenu(testId);
      expect(
        await screen.findByRole("menuitem", {
          name: "Zur allgemeinen Lagekarte",
        }),
      ).toHaveAttribute("href", "/");
    });

    it("leads back to the Lageführung", async () => {
      renderShell();
      await openMenu(testId);
      expect(
        await screen.findByRole("menuitem", {
          name: "Zur Lageführung",
        }),
      ).toHaveAttribute("href", "/uebersicht");
    });

    it.each([
      ["Teilen", "Ansichtslinks teilen"],
      ["Standard-Ausschnitt festlegen", "Standard-Ausschnitt festlegen"],
      ["Technisches Protokoll", "Technisches Einsatzprotokoll"],
    ])(
      "returns the focus to ⋮ when the dialog of %s closes",
      async (entry, title) => {
        renderShell();
        await chooseFromMenu(entry, testId);
        await screen.findByRole("dialog", { name: title });

        await userEvent.keyboard("{Escape}");

        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        await waitFor(() =>
          expect(
            header(testId).getByRole("button", { name: "Menü" }),
          ).toHaveFocus(),
        );
      },
    );

    it("disables Standard-Ausschnitt festlegen when told to", async () => {
      renderShell({ setDefaultViewDisabled: true });
      await openMenu(testId);
      expect(
        await screen.findByRole("menuitem", {
          name: "Standard-Ausschnitt festlegen",
        }),
      ).toBeDisabled();
    });
  });

  it("offers the running ETB as a PDF from the menu only when given", async () => {
    renderShell({ interimPdfUrl: "/rahmeneinsaetze/op-1/zwischenstand" });
    await openMenu("desktop-header");
    const item = await screen.findByRole("menuitem", {
      name: "ETB als PDF (Zwischenstand)",
    });
    expect(item).toHaveAttribute("href", "/rahmeneinsaetze/op-1/zwischenstand");
    expect(item).toHaveAttribute("download");
  });

  describe("abgeschlossen", () => {
    it("offers the archive for download from the menu", async () => {
      renderShell({
        status: "closed",
        archiveUrl: "/rahmeneinsaetze/op-1/archiv",
      });
      await openMenu("desktop-header");
      const item = await screen.findByRole("menuitem", {
        name: "Archiv herunterladen (PDF/A)",
      });
      expect(item).toHaveAttribute("href", "/rahmeneinsaetze/op-1/archiv");
      expect(item).toHaveAttribute("download");
    });

    it("says when the archive lacks a late entry", async () => {
      renderShell({
        status: "closed",
        archiveUrl: "/rahmeneinsaetze/op-1/archiv",
        archiveOutdated: true,
      });
      await openMenu("desktop-header");
      expect(
        await screen.findByRole("menuitem", {
          name: "Archiv herunterladen (ohne letzten Nachtrag)",
        }),
      ).toHaveAttribute("href", "/rahmeneinsaetze/op-1/archiv");
    });

    it("mails the archive from the menu when mailing is set up", async () => {
      const onSend = vi.fn(async () => ({}));
      renderShell({
        status: "closed",
        frameOperationNumber: "2026-014",
        archiveUrl: "/rahmeneinsaetze/op-1/archiv",
        archiveMail: {
          preset: { recipients: ["leitung@example.org"], suggestions: [] },
          onSend,
        },
      });
      await openMenu("desktop-header");
      await userEvent.click(
        await screen.findByRole("menuitem", {
          name: "Archiv per E-Mail senden",
        }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Archiv per E-Mail senden",
      });
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Senden" }),
      );
      expect(onSend).toHaveBeenCalledWith(
        expect.objectContaining({ recipients: ["leitung@example.org"] }),
      );
    });

    it("offers no mailing without it", async () => {
      renderShell({
        status: "closed",
        archiveUrl: "/rahmeneinsaetze/op-1/archiv",
      });
      await openMenu("desktop-header");
      await screen.findByRole("menuitem", {
        name: "Archiv herunterladen (PDF/A)",
      });
      expect(screen.queryByRole("menuitem", { name: /per E-Mail/ })).toBeNull();
    });

    it("offers no Standard-Ausschnitt: nothing changes any more", async () => {
      renderShell({ status: "closed" });
      await openMenu("desktop-header");
      await screen.findByRole("menuitem", { name: "Technisches Protokoll" });
      expect(
        screen.queryByRole("menuitem", {
          name: "Standard-Ausschnitt festlegen",
        }),
      ).toBeNull();
      expect(
        screen.queryByRole("menuitem", { name: /Archiv herunterladen/ }),
      ).toBeNull();
      expect(
        screen.queryByRole("menuitem", { name: /ETB als PDF/ }),
      ).toBeNull();
    });
  });

  it("links the Patientenprotokolle from the menu only when given", async () => {
    renderShell({ patientsUrl: "/rahmeneinsaetze/op-1/patienten" });
    await openMenu("desktop-header");
    expect(
      await screen.findByRole("menuitem", { name: "Patientenprotokolle" }),
    ).toHaveAttribute("href", "/rahmeneinsaetze/op-1/patienten");
  });

  it("has no Teilen button and no Rahmeneinsätze link outside the menu on the desktop", () => {
    renderShell();
    expect(
      header("desktop-header").queryByRole("button", { name: /Teilen/ }),
    ).toBeNull();
    expect(
      header("desktop-header").queryByRole("link", { name: /Rahmeneinsätze/ }),
    ).toBeNull();
  });

  describe("Standard-Ausschnitt festlegen", () => {
    async function askToSetDefaultView(
      onSetDefaultView: () => Promise<ActionResult>,
    ) {
      renderShell({ onSetDefaultView });
      await chooseFromMenu("Standard-Ausschnitt festlegen", "desktop-header");
      return screen.findByRole("dialog", {
        name: "Standard-Ausschnitt festlegen",
      });
    }

    const confirmIn = (dialog: HTMLElement) =>
      userEvent.click(
        within(dialog).getByRole("button", { name: "Festlegen" }),
      );

    it("saves the default view only after confirming", async () => {
      const onSetDefaultView = vi.fn(async (): Promise<ActionResult> => ({}));
      const dialog = await askToSetDefaultView(onSetDefaultView);
      expect(dialog).toHaveTextContent(
        "Der aktuelle Kartenausschnitt wird zum Standard-Ausschnitt dieses Rahmeneinsatzes.",
      );
      expect(onSetDefaultView).not.toHaveBeenCalled();
      const festlegen = within(dialog).getByRole("button", {
        name: "Festlegen",
      });
      expect(buttonColor(festlegen)).toBe("blue");

      await userEvent.click(festlegen);

      expect(onSetDefaultView).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("does not save on Abbrechen", async () => {
      const onSetDefaultView = vi.fn(async (): Promise<ActionResult> => ({}));
      const dialog = await askToSetDefaultView(onSetDefaultView);
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Abbrechen" }),
      );

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(onSetDefaultView).not.toHaveBeenCalled();
    });

    it.each([
      [
        "the error when saving fails",
        async (): Promise<ActionResult> => ({
          error: "Ungültiger Ausschnitt.",
        }),
        "Ungültiger Ausschnitt.",
      ],
      [
        "a fallback when saving throws",
        async (): Promise<ActionResult> => {
          throw new Error("DB weg");
        },
        "Das hat nicht geklappt. Bitte erneut versuchen.",
      ],
    ])("keeps the confirmation open and shows %s", async (_, save, message) => {
      const dialog = await askToSetDefaultView(save);
      await confirmIn(dialog);

      expect(within(dialog).getByRole("alert")).toHaveTextContent(message);
    });

    it("locks Abbrechen while saving", async () => {
      const dialog = await askToSetDefaultView(
        () => new Promise<ActionResult>(() => {}),
      );
      await confirmIn(dialog);

      expect(
        within(dialog).getByRole("button", { name: "Abbrechen" }),
      ).toBeDisabled();
    });
  });

  describe("revoking a view link from Teilen", () => {
    const revocableShell = (
      onRevokeViewLink: (id: string) => Promise<ActionResult>,
      viewLinks = [
        viewLinkItem({ id: "1", label: "Leitstelle", token: "tok-a" }),
      ],
    ) => shell({ viewLinks, onRevokeViewLink });

    async function askToRevoke(
      onRevokeViewLink: (id: string) => Promise<ActionResult> = vi.fn(
        async () => ({}),
      ),
    ) {
      const { rerender } = render(revocableShell(onRevokeViewLink));
      await chooseFromMenu("Teilen", "desktop-header");
      await userEvent.click(
        await screen.findByRole("button", { name: "Leitstelle widerrufen" }),
      );
      const confirmation = await screen.findByRole("dialog", {
        name: "Ansichtslink „Leitstelle“ widerrufen",
      });
      return { confirmation, rerender };
    }

    const shareDialog = () =>
      screen.getByRole("dialog", { name: "Ansichtslinks teilen" });

    it.each([
      [
        "on Abbrechen",
        (confirmation: HTMLElement) =>
          userEvent.click(
            within(confirmation).getByRole("button", { name: "Abbrechen" }),
          ),
      ],
      [
        "on ×",
        (confirmation: HTMLElement) => clickModalCloseButton(confirmation),
      ],
      ["on Escape", () => userEvent.keyboard("{Escape}")],
      ["on a click beside the confirmation", () => clickModalOverlay()],
    ])(
      "closes only the confirmation %s and returns to Teilen with the link",
      async (_, cancel) => {
        const { confirmation } = await askToRevoke();

        await cancel(confirmation);

        await waitFor(() =>
          expect(
            screen.queryByRole("dialog", {
              name: "Ansichtslink „Leitstelle“ widerrufen",
            }),
          ).toBeNull(),
        );
        expect(within(shareDialog()).getByText("Leitstelle")).toBeVisible();
        await waitFor(() =>
          expect(
            screen.getByRole("button", { name: "Leitstelle widerrufen" }),
          ).toHaveFocus(),
        );
      },
    );

    it("keeps the focus in Teilen after the link is revoked, so Enter does not close it", async () => {
      const onRevokeViewLink = vi.fn(async () => {
        rerender(revocableShell(onRevokeViewLink, []));
        return {};
      });
      const { confirmation, rerender } = await askToRevoke(onRevokeViewLink);

      await userEvent.click(
        within(confirmation).getByRole("button", {
          name: "Widerrufen",
        }),
      );

      await waitFor(() => expect(shareDialog()).toHaveFocus());
      await userEvent.keyboard("{Enter}");
      expect(shareDialog()).toBeInTheDocument();
      expect(within(shareDialog()).queryByText("Leitstelle")).toBeNull();
    });

    it.each([
      ["on Escape", () => userEvent.keyboard("{Escape}")],
      ["on a click beside the confirmation", () => clickModalOverlay()],
    ])("keeps both dialogs open %s while revoking", async (_, cancel) => {
      const onRevokeViewLink = vi.fn(() => new Promise<ActionResult>(() => {}));
      const { confirmation } = await askToRevoke(onRevokeViewLink);

      await userEvent.click(
        within(confirmation).getByRole("button", {
          name: "Widerrufen",
        }),
      );
      await cancel();

      expect(onRevokeViewLink).toHaveBeenCalledWith("1");
      expect(confirmation).toBeInTheDocument();
      expect(shareDialog()).toBeInTheDocument();
    });
  });

  it("shows no connection-lost symbol on either header size while connected", () => {
    renderShell({ connected: true });
    for (const testId of HEADER_TEST_IDS) {
      expect(
        header(testId).queryByRole("button", { name: CONNECTION_LOST_LABEL }),
      ).toBeNull();
    }
  });

  it("shows an orange connection-lost symbol on both header sizes when disconnected, each with a popover explaining it, and no banner", async () => {
    renderShell({ connected: false });
    expect(screen.queryByRole("status")).toBeNull();
    for (const testId of HEADER_TEST_IDS) {
      const button = header(testId).getByRole("button", {
        name: CONNECTION_LOST_LABEL,
      });
      await userEvent.click(button);
      const dialog = await screen.findByRole("dialog");
      expect(
        within(dialog).getByText(CONNECTION_LOST_LABEL),
      ).toBeInTheDocument();
      await userEvent.click(button);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
  });
});
