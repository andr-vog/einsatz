import { MantineProvider, mergeThemeOverrides } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import {
  type RenderOptions,
  render as rtlRender,
  screen,
} from "@testing-library/react";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { ReactElement, ReactNode } from "react";
import { vi } from "vitest";
import { ActionNotifications } from "@/app/ActionNotifications";
import { cssVariablesResolver, theme } from "@/app/theme";

// Stub-Router, damit Client-Komponenten mit useRouter() (z. B. router.refresh) in Tests laufen.
export const routerRefresh = vi.fn();
export const routerReplace = vi.fn();
const stubRouter: AppRouterInstance = {
  refresh: routerRefresh,
  push: vi.fn(),
  replace: routerReplace,
  back: vi.fn(),
  forward: vi.fn(),
  prefetch: vi.fn(),
  bfcacheId: "stub",
};

// Benachrichtigungen verschwinden ohne Ausblenden, wie die übrigen
// Transitions unter env="test".
const testTheme = mergeThemeOverrides(theme, {
  components: {
    Notifications: Notifications.extend({
      defaultProps: { transitionDuration: 0 },
    }),
  },
});

export function Providers({ children }: { children: ReactNode }) {
  return (
    <AppRouterContext.Provider value={stubRouter}>
      {/* env="test": keine Transitions/Portale, und Popover blenden sich nicht
          aus, weil jsdom alles mit 0×0 misst (sonst Flake unter Last). */}
      <MantineProvider
        theme={testTheme}
        cssVariablesResolver={cssVariablesResolver}
        env="test"
      >
        <div data-testid="notifications">
          <ActionNotifications />
        </div>
        {children}
      </MantineProvider>
    </AppRouterContext.Provider>
  );
}

export function render(
  ui: ReactElement,
  options?: Omit<RenderOptions, "wrapper">,
) {
  return rtlRender(ui, { wrapper: Providers, ...options });
}

/**
 * Wo die Benachrichtigungen stehen. Ohne Portale (env="test") liegen sie im
 * selben Container wie das Gerenderte; ein Fehler, der im Formular stehen
 * soll, ist daran zu unterscheiden, dass er nicht hier liegt.
 */
export const notificationArea = () => screen.getByTestId("notifications");

export * from "@testing-library/react";
