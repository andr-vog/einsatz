"use client";

import { Stack } from "@mantine/core";
import { IconHome, IconLock, IconLockOpen } from "@tabler/icons-react";
import { IconButton } from "@/app/IconButton";

/**
 * Die Kartenknöpfe unten rechts: das Schloss (falls die Karte von sich aus
 * springen kann) und zurück zum Standard-Ausschnitt.
 */
export function MapControls({
  onReturnToDefault,
  canReturnToDefault,
  locked = false,
  onToggleLock,
}: {
  onReturnToDefault: () => void;
  canReturnToDefault: boolean;
  /** Gesperrt springt die Karte nicht von sich aus (Spezifikation 17). */
  locked?: boolean;
  /** Ohne gibt es kein Schloss, etwa wo die Karte nie von sich aus springt. */
  onToggleLock?: () => void;
}) {
  return (
    <Stack
      role="group"
      aria-label="Kartenknöpfe"
      gap={8}
      className="map-controls"
    >
      {onToggleLock && (
        <IconButton
          variant={locked ? "filled" : "default"}
          size="lg"
          label={locked ? "Karte entsperren" : "Karte sperren"}
          aria-pressed={locked}
          hint={
            locked
              ? "Gesperrt: Die Karte springt nicht von sich aus."
              : "Sperren: Die Karte springt nicht mehr von sich aus."
          }
          onClick={onToggleLock}
        >
          {locked ? <IconLock size={18} /> : <IconLockOpen size={18} />}
        </IconButton>
      )}
      <IconButton
        variant="default"
        size="lg"
        label="Zum Standard-Ausschnitt zurück"
        disabled={!canReturnToDefault}
        onClick={onReturnToDefault}
      >
        <IconHome size={18} />
      </IconButton>
    </Stack>
  );
}
