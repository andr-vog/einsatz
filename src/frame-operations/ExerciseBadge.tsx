import { Badge } from "@mantine/core";

/**
 * Kennzeichnet eine Übung/Test überall, wo ein Rahmeneinsatz steht: in
 * Übersichten und in der Kopfzeile. Ein echter bekommt nichts.
 */
export function ExerciseBadge({ exercise }: { exercise: boolean | undefined }) {
  if (!exercise) return null;
  return (
    <Badge
      color="violet"
      variant="filled"
      title="Übung/Test: zählt nicht als echter Einsatz und lässt sich löschen"
      style={{ flexShrink: 0 }}
    >
      Übung
    </Badge>
  );
}
