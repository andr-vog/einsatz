"use client";

import { MantineProvider } from "@mantine/core";
import type { ReactNode } from "react";
import { cssVariablesResolver, theme } from "./theme";

/**
 * Mantine für die ganze App: Theme, eigene Farbvariablen für beide Schemata
 * und „Automatisch“ als Standard der Darstellung (Spezifikation 25). Eine
 * Client-Komponente, weil der Resolver eine Funktion ist, die keine Server
 * Component an eine Client-Komponente geben darf.
 */
export function AppMantineProvider({ children }: { children: ReactNode }) {
  return (
    <MantineProvider
      theme={theme}
      cssVariablesResolver={cssVariablesResolver}
      defaultColorScheme="auto"
    >
      {children}
    </MantineProvider>
  );
}
