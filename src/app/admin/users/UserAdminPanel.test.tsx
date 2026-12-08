import { MantineProvider } from "@mantine/core";
import { render as rtlRender } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { buttonColor } from "@/test/button-color";
import {
  fireEvent,
  notificationArea,
  render,
  screen,
  waitFor,
  within,
} from "@/test/render";
import {
  type AccountSummary,
  UserAdminPanel,
  type UserAdminPanelProps,
} from "./UserAdminPanel";

const accounts: AccountSummary[] = [
  {
    id: "a1",
    username: "chef",
    role: "admin",
    active: true,
    lockedUntil: null,
    twoFactor: false,
    passkeys: [],
    setupLinkUntil: null,
  },
  {
    id: "u1",
    username: "anna",
    role: "fuehrung",
    active: true,
    lockedUntil: null,
    twoFactor: false,
    passkeys: [],
    setupLinkUntil: null,
  },
  {
    id: "u2",
    username: "otto",
    role: "mitarbeit",
    active: false,
    lockedUntil: null,
    twoFactor: false,
    passkeys: [],
    setupLinkUntil: null,
  },
];

function setup(over: Partial<UserAdminPanelProps> = {}) {
  const props: UserAdminPanelProps = {
    accounts,
    onCreate: vi.fn(async () => ({})),
    onSetRole: vi.fn(async () => ({})),
    onResetPassword: vi.fn(async () => ({})),
    onSetActive: vi.fn(async () => ({})),
    onDelete: vi.fn(async () => ({})),
    onUnlock: vi.fn(async () => ({})),
    onResetTwoFactor: vi.fn(async () => ({})),
    onRemovePasskey: vi.fn(async () => ({})),
    onCreateSetupLink: vi.fn(async () => ({
      token: "tok-123",
      expiresAt: "2026-12-04T18:00:00Z",
    })),
    onRevokeSetupLink: vi.fn(async () => ({})),
    onSetEmail: vi.fn(async () => ({})),
    ...over,
  };
  render(<UserAdminPanel {...props} />);
  return props;
}

const rowOf = (username: string) => {
  const row = [
    ...document.querySelectorAll<HTMLElement>("[data-account]"),
  ].find((r) => within(r).queryByText(username));
  if (!row) throw new Error(`no account row for ${username}`);
  return row;
};

/** Die Rolle als Abzeichen, nicht als Auswahl im Menü daneben. */
const NOT_OPTIONS = { ignore: "option, script, style" };

const PASSWORD_RULES = "12 Zeichen bis 72 Byte, nicht der Nutzername.";

describe("UserAdminPanel", () => {
  it("lists each account with its role, and marks deactivated ones", () => {
    setup();
    expect(
      within(rowOf("chef")).getByText("Admin", NOT_OPTIONS),
    ).toBeInTheDocument();
    expect(
      within(rowOf("anna")).getByText("Führung", NOT_OPTIONS),
    ).toBeInTheDocument();
    expect(
      within(rowOf("otto")).getByText("Mitarbeit (alte Rolle)", NOT_OPTIONS),
    ).toBeInTheDocument();
    expect(within(rowOf("otto")).getByText("deaktiviert")).toBeInTheDocument();
    expect(within(rowOf("anna")).queryByText("deaktiviert")).toBeNull();
  });

  it("creates an account with the chosen role, Führung unless chosen otherwise", async () => {
    const props = setup();
    fireEvent.change(screen.getByLabelText(/Nutzername/), {
      target: { value: "bob" },
    });
    fireEvent.change(screen.getByLabelText(/Start-Passwort/), {
      target: { value: "a-good-password" },
    });
    expect(screen.getByLabelText("Rolle")).toHaveValue("fuehrung");
    await userEvent.selectOptions(screen.getByLabelText("Rolle"), "Admin");
    await userEvent.click(
      screen.getByRole("button", { name: "Konto anlegen" }),
    );
    expect(props.onCreate).toHaveBeenCalledWith(
      "bob",
      "a-good-password",
      "admin",
    );
  });

  it("offers only Admin, Führung and a display: Mitarbeit and Einsatzleiter mobil go into Helfer", () => {
    setup();
    expect(
      [...(screen.getByLabelText("Rolle") as HTMLSelectElement).options].map(
        (o) => o.text,
      ),
    ).toEqual([
      "Admin",
      "Führung",
      "Anzeige (Funktionskonto)",
      "UHS-Tablet (Funktionskonto)",
      "BR-Tablet (Funktionskonto)",
    ]);
    expect(
      [
        ...(screen.getByLabelText("Rolle von anna") as HTMLSelectElement)
          .options,
      ].map((o) => o.text),
    ).toEqual(["Admin", "Führung"]);
  });

  it("offers no role change for a Helfer, who is managed under „Helfer“", () => {
    setup({
      accounts: [
        ...accounts,
        {
          id: "h1",
          username: "STMLeaLang",
          role: "helfer",
          active: true,
          lockedUntil: null,
          twoFactor: false,
          passkeys: [],
          setupLinkUntil: null,
        },
      ],
    });
    expect(screen.queryByLabelText("Rolle von STMLeaLang")).toBeNull();
  });

  it("creates a display without a password, and offers it a setup link but no role change", async () => {
    const props = setup({
      accounts: [
        ...accounts,
        {
          id: "f1",
          username: "ELW-Anzeige",
          role: "funktion",
          deviceKind: "anzeige",
          active: true,
          lockedUntil: null,
          twoFactor: false,
          passkeys: [],
          setupLinkUntil: null,
        },
      ],
    });
    fireEvent.change(screen.getByLabelText(/Nutzername/), {
      target: { value: "Saal-TV" },
    });
    await userEvent.selectOptions(
      screen.getByLabelText("Rolle"),
      "Anzeige (Funktionskonto)",
    );
    expect(screen.queryByLabelText(/Start-Passwort/)).toBeNull();
    expect(screen.getByText(/Fernseher im ELW/)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Konto anlegen" }),
    );
    expect(props.onCreate).toHaveBeenCalledWith(
      "Saal-TV",
      "",
      "funktion",
      "anzeige",
    );

    expect(screen.queryByLabelText("Rolle von ELW-Anzeige")).toBeNull();
    expect(
      within(rowOf("ELW-Anzeige")).getByText("Gerät · Anzeige"),
    ).toBeInTheDocument();
    expect(
      within(rowOf("ELW-Anzeige")).getByRole("button", {
        name: "Einrichtungslink",
      }),
    ).toBeInTheDocument();
  });

  it("creates a BR-Tablet, saying where it works", async () => {
    const props = setup();
    fireEvent.change(screen.getByLabelText(/Nutzername/), {
      target: { value: "BR-Tablet-1" },
    });
    await userEvent.selectOptions(
      screen.getByLabelText("Rolle"),
      "BR-Tablet (Funktionskonto)",
    );
    expect(
      screen.getByText(/einem Bereitstellungsraum zu/),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Konto anlegen" }),
    );
    expect(props.onCreate).toHaveBeenCalledWith(
      "BR-Tablet-1",
      "",
      "funktion",
      "bereitstellungsraum",
    );
  });

  it("creates a UHS-Tablet, saying how it is unlocked", async () => {
    const props = setup();
    fireEvent.change(screen.getByLabelText(/Nutzername/), {
      target: { value: "UHS-Tablet-1" },
    });
    await userEvent.selectOptions(
      screen.getByLabelText("Rolle"),
      "UHS-Tablet (Funktionskonto)",
    );
    expect(screen.getByText(/persönlichen Tablet-PIN/)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Konto anlegen" }),
    );
    expect(props.onCreate).toHaveBeenCalledWith(
      "UHS-Tablet-1",
      "",
      "funktion",
      "uhs",
    );
  });

  it("offers to convert an account with an old role into a Helfer", async () => {
    const onConvert = vi.fn(async () => ({}));
    setup({
      accounts: [
        ...accounts,
        {
          id: "u3",
          username: "carla",
          role: "mitarbeit",
          active: false,
          lockedUntil: null,
          twoFactor: false,
          passkeys: [],
          setupLinkUntil: null,
        },
      ],
      convert: {
        units: [{ id: "o1", name: "OV Steinheim", abbreviation: "STM" }],
        onConvert,
      },
    });
    expect(screen.getByText(/2 Konten haben noch/)).toBeInTheDocument();
    expect(screen.getByLabelText("Rolle von carla")).toHaveValue("mitarbeit");
    expect(
      within(rowOf("anna")).queryByRole("button", {
        name: "In Helfer umwandeln",
      }),
    ).toBeNull();
    await userEvent.click(
      within(rowOf("carla")).getByRole("button", {
        name: "In Helfer umwandeln",
      }),
    );
    expect(
      await screen.findByRole("dialog", { name: "In Helfer umwandeln" }),
    ).toHaveTextContent(/carla/);
  });

  describe("a Funktionskonto", () => {
    const EL: AccountSummary = {
      id: "m1",
      username: "el-nord",
      role: "funktion",
      deviceKind: "anzeige",
      active: true,
      lockedUntil: null,
      twoFactor: false,
      passkeys: [],
      setupLinkUntil: null,
    };

    it("gets a setup link with a QR code instead of a password reset", async () => {
      const props = setup({ accounts: [...accounts, EL] });
      const row = rowOf("el-nord");
      expect(
        within(row).queryByRole("button", { name: "Passwort zurücksetzen" }),
      ).toBeNull();
      await userEvent.click(
        within(row).getByRole("button", { name: "Einrichtungslink" }),
      );

      expect(props.onCreateSetupLink).toHaveBeenCalledWith("m1");
      const dialog = await screen.findByRole("dialog", {
        name: "Einrichtungslink für el-nord",
      });
      expect(dialog).toHaveTextContent(
        `${window.location.origin}/einrichten/tok-123`,
      );
      expect(dialog).toHaveTextContent("bis 04.12.26, 19:00");
      expect(
        within(dialog).getByRole("img", { name: "QR-Code Einrichtungslink" }),
      ).toBeInTheDocument();
    });

    it("asks first when a new setup link would remove passkeys", async () => {
      const withPasskey: AccountSummary = {
        ...EL,
        passkeys: [
          {
            id: "p1",
            name: "Diensthandy",
            createdAt: "2026-12-01T08:00:00Z",
            lastUsedAt: null,
          },
        ],
      };
      const props = setup({ accounts: [...accounts, withPasskey] });
      await userEvent.click(
        within(rowOf("el-nord")).getByRole("button", {
          name: "Einrichtungslink",
        }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Neuer Einrichtungslink",
      });
      expect(dialog).toHaveTextContent(
        "Die Passkeys von el-nord werden entfernt.",
      );
      expect(props.onCreateSetupLink).not.toHaveBeenCalled();
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Link erzeugen" }),
      );
      expect(props.onCreateSetupLink).toHaveBeenCalledWith("m1");
      expect(
        await screen.findByRole("dialog", {
          name: "Einrichtungslink für el-nord",
        }),
      ).toBeInTheDocument();
    });

    it("shows an open setup link and revokes it", async () => {
      const props = setup({
        accounts: [
          ...accounts,
          { ...EL, setupLinkUntil: "2026-12-04T18:00:00Z" },
        ],
      });
      const row = rowOf("el-nord");
      expect(row).toHaveTextContent("Link offen bis 19:00");
      await userEvent.click(
        within(row).getByRole("button", { name: "Link widerrufen" }),
      );
      expect(props.onRevokeSetupLink).toHaveBeenCalledWith("m1");
    });

    it("shows why no setup link came", async () => {
      setup({
        accounts: [...accounts, EL],
        onCreateSetupLink: vi.fn(async () => ({
          error: "Das Konto ist deaktiviert.",
        })),
      });
      await userEvent.click(
        within(rowOf("el-nord")).getByRole("button", {
          name: "Einrichtungslink",
        }),
      );
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Das Konto ist deaktiviert.",
      );
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("names the password rules under the start password", () => {
    setup();
    expect(screen.getByLabelText(/Start-Passwort/)).toHaveAccessibleDescription(
      PASSWORD_RULES,
    );
  });

  describe("changing a role", () => {
    const askToChange = async (username: string, role: string) => {
      await userEvent.selectOptions(
        screen.getByLabelText(`Rolle von ${username}`),
        role,
      );
      return screen.findByRole("dialog", { name: "Rolle ändern" });
    };
    const confirm = (dialog: HTMLElement) =>
      userEvent.click(
        within(dialog).getByRole("button", { name: "Rolle ändern" }),
      );

    it("asks first, saying that the sessions end, and changes only once confirmed", async () => {
      const props = setup();
      const dialog = await askToChange("anna", "Admin");

      expect(dialog).toHaveTextContent(
        "Die Rolle von anna wird von Führung auf Admin geändert. Alle Sitzungen von anna enden.",
      );
      expect(props.onSetRole).not.toHaveBeenCalled();
      expect(screen.getByLabelText("Rolle von anna")).toHaveValue("fuehrung");

      await confirm(dialog);

      expect(props.onSetRole).toHaveBeenCalledWith("u1", "admin");
    });

    it("changes nothing when cancelled", async () => {
      const props = setup();
      const dialog = await askToChange("anna", "Admin");
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Abbrechen" }),
      );
      expect(props.onSetRole).not.toHaveBeenCalled();
    });

    it("offers no role change and no password reset for the admin's own account", () => {
      setup({ currentUserId: "a1" });
      const own = rowOf("chef");
      expect(within(own).queryByLabelText("Rolle von chef")).toBeNull();
      expect(
        within(own).queryByRole("button", { name: "Passwort zurücksetzen" }),
      ).toBeNull();
      expect(
        within(rowOf("anna")).getByLabelText("Rolle von anna"),
      ).toBeInTheDocument();
    });

    it("shows a returned error in the open confirmation (e.g. last-admin protection)", async () => {
      const message =
        "Der letzte verbleibende Admin kann nicht einer anderen Rolle zugeordnet werden.";
      setup({ onSetRole: async () => ({ error: message }) });
      const dialog = await askToChange("chef", "Führung");

      await confirm(dialog);

      expect(await within(dialog).findByRole("alert")).toHaveTextContent(
        message,
      );
      expect(notificationArea()).not.toContainElement(
        within(dialog).getByRole("alert"),
      );
    });
  });

  it("reactivates a deactivated account at once, but none with an old role", async () => {
    const props = setup({
      accounts: [
        ...accounts,
        { ...accounts[1], id: "u4", username: "fritz", active: false },
      ],
    });
    await userEvent.click(
      within(rowOf("fritz")).getByRole("button", { name: "Reaktivieren" }),
    );
    expect(props.onSetActive).toHaveBeenCalledWith("u4", true);
    expect(
      within(rowOf("otto")).queryByRole("button", { name: "Reaktivieren" }),
    ).toBeNull();
  });

  it("offers no way to deactivate the admin's own account", () => {
    setup({ currentUserId: "a1" });
    expect(
      within(rowOf("chef")).queryByRole("button", { name: "Deaktivieren" }),
    ).toBeNull();
    expect(
      within(rowOf("anna")).getByRole("button", { name: "Deaktivieren" }),
    ).toBeInTheDocument();
  });

  it("marks active admins without a passkey, since only a passkey gets past a lock", () => {
    setup({
      accounts: [
        ...accounts,
        {
          id: "a2",
          username: "berta",
          role: "admin",
          active: true,
          lockedUntil: null,
          twoFactor: true,
          passkeys: [
            {
              id: "p1",
              name: "iPhone",
              createdAt: "2026-11-01T10:00:00Z",
              lastUsedAt: null,
            },
          ],
          setupLinkUntil: null,
        },
      ],
    });
    expect(
      within(rowOf("chef")).getByText("ohne Passkey", NOT_OPTIONS),
    ).toBeInTheDocument();
    expect(within(rowOf("berta")).queryByText("ohne Passkey")).toBeNull();
    expect(within(rowOf("anna")).queryByText("ohne Passkey")).toBeNull();
  });

  describe("a locked account", () => {
    const LOCKED = "2026-11-28T12:35:00Z";
    const withLocked = (id: string) =>
      accounts.map((a) => (a.id === id ? { ...a, lockedUntil: LOCKED } : a));

    it("shows until when it is locked, in Berlin time, and lifts the lock", async () => {
      const props = setup({ accounts: withLocked("u1") });
      expect(
        within(rowOf("anna")).getByText("gesperrt bis 13:35", NOT_OPTIONS),
      ).toBeInTheDocument();
      await userEvent.click(
        within(rowOf("anna")).getByRole("button", { name: "Sperre aufheben" }),
      );
      expect(props.onUnlock).toHaveBeenCalledWith("u1");
    });

    it("offers no way to lift the admin's own lock", () => {
      setup({ accounts: withLocked("a1"), currentUserId: "a1" });
      expect(
        within(rowOf("chef")).getByText("gesperrt bis 13:35", NOT_OPTIONS),
      ).toBeInTheDocument();
      expect(
        within(rowOf("chef")).queryByRole("button", {
          name: "Sperre aufheben",
        }),
      ).toBeNull();
    });

    it("offers nothing for an account that is not locked", () => {
      setup();
      expect(
        screen.queryByRole("button", { name: "Sperre aufheben" }),
      ).toBeNull();
      expect(screen.queryByText(/gesperrt bis/)).toBeNull();
    });
  });

  describe("resetting the Zwei-Faktor-Anmeldung", () => {
    const withTwoFactor = (...ids: string[]) =>
      accounts.map((a) => (ids.includes(a.id) ? { ...a, twoFactor: true } : a));

    it("marks accounts with 2FA and resets it only once confirmed", async () => {
      const props = setup({ accounts: withTwoFactor("u1") });
      expect(
        within(rowOf("anna")).getByText("2FA aktiv", NOT_OPTIONS),
      ).toBeInTheDocument();
      await userEvent.click(
        within(rowOf("anna")).getByRole("button", { name: "2FA zurücksetzen" }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Zwei-Faktor-Anmeldung zurücksetzen",
      });
      expect(dialog).toHaveTextContent(
        "TOTP und Wiederherstellungscodes von anna werden gelöscht, alle Sitzungen enden.",
      );
      expect(props.onResetTwoFactor).not.toHaveBeenCalled();

      await userEvent.click(
        within(dialog).getByRole("button", { name: "Zurücksetzen" }),
      );

      expect(props.onResetTwoFactor).toHaveBeenCalledWith("u1");
    });

    it("offers no reset for the admin's own account or one without 2FA", () => {
      setup({ accounts: withTwoFactor("a1"), currentUserId: "a1" });
      expect(
        screen.queryByRole("button", { name: "2FA zurücksetzen" }),
      ).toBeNull();
    });
  });

  describe("passkeys of an account", () => {
    const PASSKEY = {
      id: "p1",
      name: "Diensthandy",
      createdAt: "2026-12-01T08:00:00Z",
      lastUsedAt: null,
    };
    const annaWithPasskey = () =>
      accounts.map((a) =>
        a.id === "u1" ? { ...a, twoFactor: true, passkeys: [PASSKEY] } : a,
      );

    it("shows them and removes one", async () => {
      const props = setup({ accounts: annaWithPasskey() });
      expect(
        within(rowOf("chef")).queryByRole("button", { name: /Passkeys/ }),
      ).toBeNull();
      await userEvent.click(
        within(rowOf("anna")).getByRole("button", { name: "Passkeys (1)" }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Passkeys von anna",
      });
      await userEvent.click(
        within(dialog).getByRole("button", {
          name: "Passkey Diensthandy entfernen",
        }),
      );
      expect(props.onRemovePasskey).toHaveBeenCalledWith("u1", "p1");
    });

    it("says that a reset of password, 2FA or role removes them", async () => {
      setup({ accounts: annaWithPasskey() });
      const REMOVED = "Die Passkeys von anna werden entfernt.";

      await userEvent.click(
        within(rowOf("anna")).getByRole("button", { name: "2FA zurücksetzen" }),
      );
      expect(
        await screen.findByRole("dialog", {
          name: "Zwei-Faktor-Anmeldung zurücksetzen",
        }),
      ).toHaveTextContent(REMOVED);
      await userEvent.click(screen.getByRole("button", { name: "Abbrechen" }));

      fireEvent.change(screen.getByLabelText("Rolle von anna"), {
        target: { value: "admin" },
      });
      expect(
        await screen.findByRole("dialog", { name: "Rolle ändern" }),
      ).toHaveTextContent(REMOVED);
      await userEvent.click(screen.getByRole("button", { name: "Abbrechen" }));

      await userEvent.click(
        within(rowOf("anna")).getByRole("button", {
          name: /Passwort zurücksetzen/,
        }),
      );
      expect(rowOf("anna")).toHaveTextContent(REMOVED);
    });
  });

  describe("deleting an account", () => {
    it("offers it only for a deactivated account, and not for the admin's own", () => {
      setup({
        currentUserId: "u2",
        accounts: [
          ...accounts,
          { ...accounts[1], id: "u3", username: "ida", active: false },
        ],
      });
      expect(
        within(rowOf("anna")).queryByRole("button", { name: "Löschen" }),
      ).toBeNull();
      expect(
        within(rowOf("otto")).queryByRole("button", { name: "Löschen" }),
      ).toBeNull();
      expect(
        within(rowOf("ida")).getByRole("button", { name: "Löschen" }),
      ).toBeInTheDocument();
    });

    it("asks in a dialog, says the name stays in the protocols, and deletes only once confirmed", async () => {
      const onDelete = vi.fn(async () => ({}));
      setup({ onDelete });

      await userEvent.click(
        within(rowOf("otto")).getByRole("button", { name: "Löschen" }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Konto löschen",
      });

      expect(dialog).toHaveTextContent(
        "Das Konto otto wird mit Passwort, Passkeys und zweitem Faktor gelöscht. Im ETB und in den Protokollen bleibt der Name stehen; für neue Konten ist er danach gesperrt.",
      );
      const confirm = within(dialog).getByRole("button", {
        name: "Endgültig löschen",
      });
      expect(buttonColor(confirm)).toBe("red");
      expect(onDelete).not.toHaveBeenCalled();

      await userEvent.click(confirm);

      expect(onDelete).toHaveBeenCalledWith("u2");
      expect(onDelete).toHaveBeenCalledTimes(1);
    });
  });

  describe("deactivating an account", () => {
    const askToDeactivate = async (username = "anna") => {
      await userEvent.click(
        within(rowOf(username)).getByRole("button", { name: "Deaktivieren" }),
      );
      return screen.findByRole("dialog", { name: "Konto deaktivieren" });
    };
    const confirmButton = (dialog: HTMLElement) =>
      within(dialog).getByRole("button", { name: "Deaktivieren" });

    it("asks in a dialog and deactivates only once confirmed", async () => {
      const onSetActive = vi.fn(async () => ({}));
      setup({ onSetActive });

      const dialog = await askToDeactivate("anna");

      expect(dialog).toHaveTextContent(
        "Das Konto anna wird deaktiviert, alle seine Sitzungen enden. Es lässt sich später reaktivieren.",
      );
      expect(buttonColor(confirmButton(dialog))).toBe("red");
      expect(onSetActive).not.toHaveBeenCalled();

      await userEvent.click(confirmButton(dialog));

      expect(onSetActive).toHaveBeenCalledWith("u1", false);
      expect(onSetActive).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("keeps the account name while the cancelled confirmation fades out", async () => {
      // Without env="test", so the modal keeps its exit transition.
      rtlRender(
        <MantineProvider>
          <UserAdminPanel
            accounts={accounts}
            onCreate={vi.fn()}
            onSetRole={vi.fn()}
            onResetPassword={vi.fn()}
            onSetActive={vi.fn()}
            onDelete={vi.fn()}
            onUnlock={vi.fn()}
            onResetTwoFactor={vi.fn()}
            onRemovePasskey={vi.fn()}
            onCreateSetupLink={vi.fn()}
            onRevokeSetupLink={vi.fn()}
            onSetEmail={vi.fn()}
          />
        </MantineProvider>,
      );
      const dialog = await askToDeactivate("anna");

      await userEvent.click(
        within(dialog).getByRole("button", { name: "Abbrechen" }),
      );

      expect(dialog).toHaveTextContent("Das Konto anna wird deaktiviert");
    });

    it("dismisses an earlier error above the account list when asking", async () => {
      setup({
        onResetPassword: async () => ({
          error: "Das Passwort muss mindestens 12 Zeichen lang sein.",
        }),
      });
      await userEvent.click(
        within(rowOf("anna")).getByRole("button", {
          name: /Passwort zurücksetzen/,
        }),
      );
      await userEvent.click(
        within(rowOf("anna")).getByRole("button", { name: "Setzen" }),
      );
      await screen.findByRole("alert");

      await askToDeactivate("anna");

      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("shows a returned error in the open confirmation, not above the account list", async () => {
      const message =
        "Der letzte verbleibende Admin kann nicht deaktiviert werden.";
      setup({ onSetActive: async () => ({ error: message }) });
      const dialog = await askToDeactivate("chef");

      await userEvent.click(confirmButton(dialog));

      expect(await within(dialog).findByRole("alert")).toHaveTextContent(
        message,
      );
      expect(screen.getAllByRole("alert")).toHaveLength(1);
      expect(screen.getByRole("dialog")).toBe(dialog);
      expect(rowOf("chef")).toBeInTheDocument();
    });
  });

  it("disables the create button while creation is in flight", async () => {
    let resolveCreate!: (r: { error?: string }) => void;
    const onCreate = vi.fn(
      () => new Promise<{ error?: string }>((res) => (resolveCreate = res)),
    );
    setup({ onCreate });
    fireEvent.change(screen.getByLabelText(/Nutzername/), {
      target: { value: "bob" },
    });
    fireEvent.change(screen.getByLabelText(/Start-Passwort/), {
      target: { value: "a-good-password" },
    });
    const button = screen.getByRole("button", { name: "Konto anlegen" });
    await userEvent.click(button);
    expect(button).toBeDisabled();
    expect(onCreate).toHaveBeenCalledTimes(1);
    resolveCreate({});
    await waitFor(() => expect(button).toBeEnabled());
  });

  it("resets a password inline", async () => {
    const props = setup();
    await userEvent.click(
      within(rowOf("anna")).getByRole("button", {
        name: /Passwort zurücksetzen/,
      }),
    );
    fireEvent.change(within(rowOf("anna")).getByLabelText(/Neues Passwort/), {
      target: { value: "reset-password-1" },
    });
    await userEvent.click(
      within(rowOf("anna")).getByRole("button", { name: "Setzen" }),
    );
    expect(props.onResetPassword).toHaveBeenCalledWith(
      "u1",
      "reset-password-1",
    );
  });

  it("shows the error an action returns (e.g. a password rule) in itself", async () => {
    setup({
      onResetPassword: async () => ({
        error: "Das Passwort muss mindestens 12 Zeichen lang sein.",
      }),
    });
    await userEvent.click(
      within(rowOf("anna")).getByRole("button", {
        name: /Passwort zurücksetzen/,
      }),
    );
    await userEvent.click(
      within(rowOf("anna")).getByRole("button", { name: "Setzen" }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/mindestens 12 Zeichen/);
    expect(notificationArea()).not.toContainElement(alert);
  });
});

describe("UserAdminPanel e-mail addresses", () => {
  it("shows an account's address and sets a new one", async () => {
    const props = setup({
      accounts: accounts.map((a) =>
        a.username === "anna" ? { ...a, email: "anna@example.org" } : a,
      ),
    });
    const row = rowOf("anna");
    expect(within(row).getByText("anna@example.org")).toBeVisible();
    fireEvent.click(within(row).getByRole("button", { name: "E-Mail" }));
    const input = within(row).getByLabelText("E-Mail-Adresse von anna");
    expect(input).toHaveValue("anna@example.org");
    fireEvent.change(input, { target: { value: "neu@example.org" } });
    fireEvent.click(within(row).getByRole("button", { name: "Speichern" }));
    await waitFor(() =>
      expect(props.onSetEmail).toHaveBeenCalledWith(
        accounts.find((a) => a.username === "anna")?.id,
        "neu@example.org",
      ),
    );
  });

  it("offers it only for Admin and Führung", () => {
    setup();
    expect(
      within(rowOf("otto")).queryByRole("button", { name: "E-Mail" }),
    ).toBeNull();
  });
});
