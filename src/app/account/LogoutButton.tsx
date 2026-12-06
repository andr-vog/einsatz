"use client";

import { Button } from "@mantine/core";
import { confirmLogout } from "@/offline/service-worker";

/** „Abmelden“; liegen noch ETB-Einträge auf dem Gerät, fragt es erst nach. */
export function LogoutButton({ action }: { action: () => Promise<void> }) {
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!confirmLogout()) event.preventDefault();
      }}
    >
      <Button type="submit" variant="subtle" size="sm">
        Abmelden
      </Button>
    </form>
  );
}
