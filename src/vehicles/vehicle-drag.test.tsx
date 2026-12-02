import { describe, expect, it, vi } from "vitest";
import { dataTransfer } from "@/test/data-transfer";
import { fireEvent, render, screen } from "@/test/render";
import {
  useVehicleDrop,
  VEHICLE_DRAG_TYPE,
  vehicleDragProps,
} from "./vehicle-drag";

function Source({ enabled = true }: { enabled?: boolean }) {
  return (
    <div data-testid="source" {...vehicleDragProps("v1", enabled)}>
      RTW
    </div>
  );
}

function Target({ onDrop }: { onDrop: ((id: string) => void) | null }) {
  const drop = useVehicleDrop(onDrop);
  return (
    <div
      data-testid="target"
      data-drop-over={drop.over ? "" : undefined}
      {...drop.props}
    >
      Ziel
    </div>
  );
}

describe("vehicle-drag", () => {
  it("carries the vehicle from a source to a target", () => {
    const onDrop = vi.fn();
    render(
      <>
        <Source />
        <Target onDrop={onDrop} />
      </>,
    );
    const transfer = dataTransfer();

    fireEvent.dragStart(screen.getByTestId("source"), {
      dataTransfer: transfer,
    });
    expect(transfer.getData(VEHICLE_DRAG_TYPE)).toBe("v1");
    fireEvent.dragEnter(screen.getByTestId("target"), {
      dataTransfer: transfer,
    });
    expect(screen.getByTestId("target")).toHaveAttribute("data-drop-over");
    const over = fireEvent.dragOver(screen.getByTestId("target"), {
      dataTransfer: transfer,
    });
    expect(over).toBe(false);
    fireEvent.drop(screen.getByTestId("target"), { dataTransfer: transfer });

    expect(onDrop).toHaveBeenCalledWith("v1");
    expect(screen.getByTestId("target")).not.toHaveAttribute("data-drop-over");
  });

  it("makes nothing draggable when disabled", () => {
    render(<Source enabled={false} />);

    expect(screen.getByTestId("source")).not.toHaveAttribute("draggable");
  });

  it("ignores anything other than a vehicle", () => {
    const onDrop = vi.fn();
    render(<Target onDrop={onDrop} />);
    const transfer = dataTransfer();
    transfer.setData("text/plain", "Hallo");

    const over = fireEvent.dragOver(screen.getByTestId("target"), {
      dataTransfer: transfer,
    });
    fireEvent.drop(screen.getByTestId("target"), { dataTransfer: transfer });

    expect(over).toBe(true);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("accepts nothing without a drop handler", () => {
    render(<Target onDrop={null} />);
    const transfer = dataTransfer();
    transfer.setData(VEHICLE_DRAG_TYPE, "v1");

    expect(
      fireEvent.dragOver(screen.getByTestId("target"), {
        dataTransfer: transfer,
      }),
    ).toBe(true);
  });
});
