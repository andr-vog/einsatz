"use client";

import { ActionIcon, type ActionIconProps, Tooltip } from "@mantine/core";
import type { ComponentPropsWithRef, ReactNode } from "react";

type IconButtonProps = ActionIconProps &
  Omit<ComponentPropsWithRef<"button">, keyof ActionIconProps | "title"> & {
    /** Name des Knopfs, auch für Screenreader; steht im Tooltip. */
    label: string;
    /** Längerer Text für den Tooltip statt des Namens. */
    hint?: string;
    children: ReactNode;
  };

/**
 * Ein Knopf nur mit Symbol, der beim Zeigen sagt, was er tut – damit seltene
 * und neue Anwender nicht raten müssen. Taugt auch als `Menu.Target`.
 */
export function IconButton({ label, hint, ...props }: IconButtonProps) {
  return (
    <Tooltip label={hint ?? label} openDelay={300} withinPortal>
      <ActionIcon aria-label={label} {...props} />
    </Tooltip>
  );
}
