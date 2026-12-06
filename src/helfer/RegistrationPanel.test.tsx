import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/app/action-result";
import { render, screen } from "@/test/render";
import {
  RegistrationPanel,
  type RegistrationPanelProps,
} from "./RegistrationPanel";

function setup(over: Partial<RegistrationPanelProps> = {}) {
  const props: RegistrationPanelProps = {
    code: null,
    pending: [],
    present: [],
    onCreate: vi.fn(async (): Promise<ActionResult> => ({})),
    onRevoke: vi.fn(async (): Promise<ActionResult> => ({})),
    onResolve: vi.fn(async (): Promise<ActionResult> => ({})),
    ...over,
  };
  render(<RegistrationPanel {...props} />);
  return props;
}

describe("RegistrationPanel", () => {
  it("creates a Registrierungs-QR when there is none", async () => {
    const props = setup();
    await userEvent.click(
      screen.getByRole("button", { name: "Registrierungs-QR erzeugen" }),
    );
    expect(props.onCreate).toHaveBeenCalled();
  });

  it("shows the code as QR and address and revokes it", async () => {
    const props = setup({ code: "abc" });
    expect(
      screen.getByRole("img", { name: "Registrierungs-QR" }),
    ).toBeVisible();
    expect(screen.getByText(/\/registrieren\/abc$/)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Widerrufen" }));
    expect(props.onRevoke).toHaveBeenCalled();
  });

  it("confirms or refuses a waiting Registrierung", async () => {
    const props = setup({
      pending: [
        {
          id: "r1",
          displayName: "Vico Vogelgesang (STM)",
          username: "STMVicoVogelgesang",
          at: "2026-12-06T08:00:00.000Z",
        },
      ],
    });
    await userEvent.click(screen.getByRole("button", { name: "Bestätigen" }));
    expect(props.onResolve).toHaveBeenCalledWith("r1", true);
    await userEvent.click(screen.getByRole("button", { name: "Ablehnen" }));
    expect(props.onResolve).toHaveBeenCalledWith("r1", false);
  });

  it("lists who is present and marks new accounts", () => {
    setup({
      present: [
        {
          userId: "u1",
          displayName: "Stefan Koch (GRO)",
          username: "GROStefanKoch",
          since: "2026-12-06T08:00:00.000Z",
          newlyRegistered: true,
        },
      ],
    });
    expect(screen.getByRole("heading", { name: "Anwesend (1)" })).toBeVisible();
    expect(screen.getByText("Stefan Koch (GRO)")).toBeVisible();
    expect(screen.getByText("neu registriert")).toBeVisible();
  });

  it("offers no changes in a closed Rahmeneinsatz", () => {
    setup({
      readOnly: true,
      pending: [
        {
          id: "r1",
          displayName: "Vico Vogelgesang (STM)",
          username: "STMVicoVogelgesang",
          at: "2026-12-06T08:00:00.000Z",
        },
      ],
    });
    expect(screen.queryByRole("button")).toBeNull();
  });
});
