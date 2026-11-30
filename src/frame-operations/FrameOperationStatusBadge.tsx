import { Badge } from "@mantine/core";
import type { FrameOperationStatus } from "@/server/frame-operations/frame-operations";

const LOOK: Record<FrameOperationStatus, { color: string; label: string }> = {
  planned: { color: "orange", label: "in Vorbereitung" },
  active: { color: "green", label: "aktiv" },
  closed: { color: "gray", label: "abgeschlossen" },
};

/** Der Status eines Rahmeneinsatzes, in Übersicht und Kopfzeile gleich. */
export function FrameOperationStatusBadge({
  status,
  notConducted = false,
}: {
  status: FrameOperationStatus;
  notConducted?: boolean;
}) {
  const { color, label } = LOOK[status];
  return (
    <Badge color={color} style={{ flexShrink: 0 }}>
      {status === "closed" && notConducted ? "nicht durchgeführt" : label}
    </Badge>
  );
}
