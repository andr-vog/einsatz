import { describe, expect, it } from "vitest";
import { ROOM_SIGNED_OUT } from "@/server/staging/room-devices";
import { render, screen } from "@/test/render";
import { RoomSignedOut } from "./RoomDevicePages";

describe("RoomSignedOut", () => {
  it("says who allocates a BR-Tablet", () => {
    render(<RoomSignedOut />);
    expect(screen.getByRole("heading", { name: "Kein Zugang" })).toBeVisible();
    expect(screen.getByText(ROOM_SIGNED_OUT)).toBeVisible();
  });
});
