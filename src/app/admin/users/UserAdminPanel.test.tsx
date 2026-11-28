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
  { id: "a1", username: "chef", role: "admin", active: true },
  { id: "u1", username: "anna", role: "fuehrung", active: true },
  { id: "u2", username: "otto", role: "mitarbeit", active: false },
];

function setup(over: Partial<UserAdminPanelProps> = {}) {
  const props: UserAdminPanelProps = {
    accounts,
    onCreate: vi.fn(async () => ({})),
    onSetRole: vi.fn(async () => ({})),
    onResetPassword: vi.fn(async () => ({})),
    onSetActive: vi.fn(async () => ({})),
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
      within(rowOf("otto")).getByText("Mitarbeit", NOT_OPTIONS),
    ).toBeInTheDocument();
    expect(within(rowOf("otto")).getByText("deaktiviert")).toBeInTheDocument();
    expect(within(rowOf("anna")).queryByText("deaktiviert")).toBeNull();
  });

  it("creates an account with the chosen role, Mitarbeit unless chosen otherwise", async () => {
    const props = setup();
    fireEvent.change(screen.getByLabelText(/Nutzername/), {
      target: { value: "bob" },
    });
    fireEvent.change(screen.getByLabelText(/Start-Passwort/), {
      target: { value: "a-good-password" },
    });
    expect(screen.getByLabelText("Rolle")).toHaveValue("mitarbeit");
    await userEvent.selectOptions(screen.getByLabelText("Rolle"), "Führung");
    await userEvent.click(
      screen.getByRole("button", { name: "Konto anlegen" }),
    );
    expect(props.onCreate).toHaveBeenCalledWith(
      "bob",
      "a-good-password",
      "fuehrung",
    );
  });

  it("offers Admin, Führung and Mitarbeit, not yet Einsatzleiter mobil", () => {
    setup();
    expect(
      [...(screen.getByLabelText("Rolle") as HTMLSelectElement).options].map(
        (o) => o.text,
      ),
    ).toEqual(["Admin", "Führung", "Mitarbeit"]);
  });

  it("names the password rules under the start password", () => {
    setup();
    expect(screen.getByLabelText(/Start-Passwort/)).toHaveAccessibleDescription(
      PASSWORD_RULES,
    );
  });

  it("changes the role of an account", async () => {
    const props = setup();
    await userEvent.selectOptions(
      screen.getByLabelText("Rolle von anna"),
      "Mitarbeit",
    );
    expect(props.onSetRole).toHaveBeenCalledWith("u1", "mitarbeit");
  });

  it("reactivates a deactivated account at once", async () => {
    const props = setup();
    await userEvent.click(
      within(rowOf("otto")).getByRole("button", { name: "Reaktivieren" }),
    );
    expect(props.onSetActive).toHaveBeenCalledWith("u2", true);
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

  it("offers no way to delete an account", () => {
    setup();
    expect(screen.queryByRole("button", { name: /Löschen/ })).toBeNull();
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
      const onSetRole = vi.fn(async () => ({
        error:
          "Der letzte verbleibende Admin kann nicht einer anderen Rolle zugeordnet werden.",
      }));
      setup({ onSetRole });
      await userEvent.selectOptions(
        screen.getByLabelText("Rolle von chef"),
        "Führung",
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

  it("shows the error an action returns (e.g. last-admin protection) in itself", async () => {
    const onSetRole = vi.fn(async () => ({
      error:
        "Der letzte verbleibende Admin kann nicht einer anderen Rolle zugeordnet werden.",
    }));
    setup({ onSetRole });
    await userEvent.selectOptions(
      screen.getByLabelText("Rolle von chef"),
      "Führung",
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/letzte verbleibende Admin/);
    expect(notificationArea()).not.toContainElement(alert);
  });
});
