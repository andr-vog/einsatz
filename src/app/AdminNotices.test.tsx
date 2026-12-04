import { describe, expect, it } from "vitest";
import { render, screen } from "@/test/render";
import { AdminNotices } from "./AdminNotices";

describe("AdminNotices", () => {
  it("shows nothing when there is nothing to report", () => {
    render(
      <AdminNotices
        notices={{ locked: [], ownPasskeyMissing: false, setupLinksUsed: [] }}
      />,
    );
    expect(screen.queryAllByRole("alert")).toEqual([]);
  });

  it("names each locked account with the end of its lock and links to the Nutzerverwaltung", () => {
    render(
      <AdminNotices
        notices={{
          locked: [
            { username: "bernd", lockedUntil: "2026-12-03T21:15:00Z" },
            { username: "carla", lockedUntil: "2026-12-03T21:20:00Z" },
          ],
          ownPasskeyMissing: false,
          setupLinksUsed: [],
        }}
      />,
    );
    const [alert] = screen.getAllByRole("alert");
    expect(alert).toHaveTextContent("Anmeldung gesperrt");
    expect(alert).toHaveTextContent(
      "Nach zu vielen Fehlversuchen ist die Passwort-Anmeldung gesperrt: bernd bis 22:15, carla bis 22:20.",
    );
    expect(
      screen.getByRole("link", { name: "Zur Nutzerverwaltung" }),
    ).toHaveAttribute("href", "/admin/users");
  });

  it("names setup links used in the last 24 hours, so an unexpected one stands out", () => {
    render(
      <AdminNotices
        notices={{
          locked: [],
          ownPasskeyMissing: false,
          setupLinksUsed: [
            { username: "el-nord", usedAt: "2026-12-03T21:15:00Z" },
          ],
        }}
      />,
    );
    const [alert] = screen.getAllByRole("alert");
    expect(alert).toHaveTextContent("Einrichtungslink eingelöst");
    expect(alert).toHaveTextContent(
      "Über einen Einrichtungslink wurde ein Passkey angelegt: el-nord um 22:15.",
    );
    expect(
      screen.getByRole("link", { name: "Zur Nutzerverwaltung" }),
    ).toHaveAttribute("href", "/admin/users");
  });

  it("asks an admin without a passkey to add one", () => {
    render(
      <AdminNotices
        notices={{ locked: [], ownPasskeyMissing: true, setupLinksUsed: [] }}
      />,
    );
    expect(screen.getByText(/Noch kein Passkey/)).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Passkey hinzufügen" }),
    ).toHaveAttribute("href", "/account");
  });
});
