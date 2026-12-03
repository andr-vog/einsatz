import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  INVALID_ROOM_CODE,
  ROOM_SIGNED_OUT,
} from "@/server/staging/room-devices";
import { render, screen } from "@/test/render";
import { RoomCodeInvalid, RoomSignedOut, RoomSignIn } from "./RoomDevicePages";

describe("RoomSignedOut", () => {
  it("says to fetch a new QR code", () => {
    render(<RoomSignedOut />);
    expect(
      screen.getByRole("heading", { name: "Nicht angemeldet" }),
    ).toBeVisible();
    expect(screen.getByText(ROOM_SIGNED_OUT)).toBeVisible();
  });
});

describe("RoomCodeInvalid", () => {
  it("says the code is no longer valid", () => {
    render(<RoomCodeInvalid />);
    expect(screen.getByText(INVALID_ROOM_CODE)).toBeVisible();
  });
});

describe("RoomSignIn", () => {
  it("signs in only on the button", async () => {
    const onSignIn = vi.fn(async () => ({}));
    render(<RoomSignIn roomName="BR Nord" onSignIn={onSignIn} />);

    expect(
      screen.getByRole("heading", { name: "Raumgerät für „BR Nord“" }),
    ).toBeVisible();
    expect(onSignIn).not.toHaveBeenCalled();

    await userEvent.click(
      screen.getByRole("button", { name: "Als Raumgerät anmelden" }),
    );
    expect(onSignIn).toHaveBeenCalledTimes(1);
  });

  it("shows why the sign-in failed", async () => {
    render(
      <RoomSignIn
        roomName="BR Nord"
        onSignIn={async () => ({ error: INVALID_ROOM_CODE })}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Als Raumgerät anmelden" }),
    );
    expect(await screen.findByText(INVALID_ROOM_CODE)).toBeVisible();
  });
});
