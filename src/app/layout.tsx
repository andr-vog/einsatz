import type { Metadata } from "next";
import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import { ColorSchemeScript, mantineHtmlProps } from "@mantine/core";
import { headers } from "next/headers";
import { MainWindowBeacon } from "@/map/MainWindowBeacon";
import { ActionNotifications } from "./ActionNotifications";
import { AppFooter } from "./AppFooter";
import { AppMantineProvider } from "./AppMantineProvider";
import { PrintColorScheme } from "./PrintColorScheme";

export const metadata: Metadata = {
  title: "Lageführung",
  description: "Schlanke Lageführung für den Katastrophenschutz",
  robots: { index: false, follow: false },
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // Set by src/proxy.ts; reading it also renders every page per request,
  // which the nonce needs.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="de" {...mantineHtmlProps}>
      <head>
        <ColorSchemeScript defaultColorScheme="auto" nonce={nonce} />
      </head>
      <body>
        <AppMantineProvider>
          <PrintColorScheme />
          <ActionNotifications />
          <MainWindowBeacon />
          {children}
          <AppFooter />
        </AppMantineProvider>
      </body>
    </html>
  );
}
