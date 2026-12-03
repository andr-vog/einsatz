import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@/test/render";
import { AccountPasskeysModal } from "./AccountPasskeysModal";

const ACCOUNT = {
  username: "el-nord",
  passkeys: [
    {
      id: "p1",
      name: "Diensthandy",
      createdAt: "2026-12-01T08:00:00Z",
      lastUsedAt: "2026-12-02T09:30:00Z",
    },
    {
      id: "p2",
      name: "Tablet",
      createdAt: "2026-12-01T08:05:00Z",
      lastUsedAt: null,
    },
  ],
};

describe("AccountPasskeysModal", () => {
  it("lists the account's passkeys with when they were added and used", async () => {
    render(
      <AccountPasskeysModal
        account={ACCOUNT}
        onRemove={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const items = within(
      await screen.findByRole("list", { name: "Passkeys von el-nord" }),
    ).getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringMatching(
        /Diensthandy.*01\.12\.26.*zuletzt genutzt 02\.12\.26/,
      ),
      expect.stringMatching(/Tablet.*noch nie genutzt/),
    ]);
  });

  it("removes a passkey and shows a refusal", async () => {
    const onRemove = vi
      .fn()
      .mockResolvedValueOnce({ error: "Passkey nicht gefunden." });
    render(
      <AccountPasskeysModal
        account={ACCOUNT}
        onRemove={onRemove}
        onClose={vi.fn()}
      />,
    );
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Passkey Diensthandy entfernen",
      }),
    );
    expect(onRemove).toHaveBeenCalledWith("p1");
    expect(
      await screen.findByText("Passkey nicht gefunden."),
    ).toBeInTheDocument();
  });

  it("says when no passkey is left and shows nothing without an account", async () => {
    const { rerender } = render(
      <AccountPasskeysModal
        account={{ username: "el-nord", passkeys: [] }}
        onRemove={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(
      await screen.findByText("el-nord hat keinen Passkey mehr."),
    ).toBeInTheDocument();
    rerender(
      <AccountPasskeysModal
        account={null}
        onRemove={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
