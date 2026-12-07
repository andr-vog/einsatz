"use client";

import { Badge, Box, Button, Container, Group, Text } from "@mantine/core";
import { IconArrowLeft } from "@tabler/icons-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";
import type { ActionResult } from "@/app/action-result";
import { useFrameOperationEvents } from "@/map/useFrameOperationEvents";
import { UHS_LOCK_AFTER_MS } from "./device-messages";

/** Wie oft eine Bedienung dem Server höchstens gemeldet wird. */
const ACTIVITY_PING_MS = 60_000;
const IDLE_CHECK_MS = 10_000;

export interface DeviceShellProps {
  /** „UHS 1 · UHS-Gerät 2“ bzw. „Helfer 3 · Max Muster“ */
  deviceLabel: string;
  /** UHS-Gerät: wer es gerade bedient; sonst null. */
  operator: string | null;
  frameOperationName: string;
  /** Ein UHS-Gerät sperrt sich nach einer Pause; ein Helfergerät nicht. */
  locks: boolean;
  onLock: () => Promise<ActionResult>;
  onActivity: () => Promise<ActionResult>;
  /**
   * Unterseiten: der Weg zurück, etwa „Übersicht“ vom Protokoll oder „P 12“
   * von der Übergabe-Ansicht; ohne auf der Übersicht selbst. Eine installierte
   * Web-App am Tablet hat keinen Zurück-Knopf des Browsers.
   */
  back?: { href: string; label: string };
  /** Für Tests: ersetzt die Live-Verbindung. */
  eventsHook?: typeof useFrameOperationEvents;
  children: ReactNode;
}

/**
 * Der Rahmen jeder Seite eines UHS- oder Helfergeräts: wer es ist, wer es
 * bedient, „Sperren“, Live-Aktualisierung und die Bildschirmsperre nach
 * fünf Minuten ohne Bedienung (Voraussetzung 5). Bedienung hält auch die
 * Sperre auf dem Server auf; greift sie, zeigt die Seite die Sperre und
 * hält keine Inhalte mehr.
 */
export function DeviceShell(props: DeviceShellProps) {
  const router = useRouter();
  const eventsHook = props.eventsHook ?? useFrameOperationEvents;
  const { connected } = eventsHook("/patienten/events", () => router.refresh());
  const lastActivity = useRef(Date.now());
  const lastPing = useRef(Date.now());
  const { locks, onLock, onActivity } = props;

  useEffect(() => {
    if (!locks) return;
    const activity = () => {
      const now = Date.now();
      lastActivity.current = now;
      if (now - lastPing.current >= ACTIVITY_PING_MS) {
        lastPing.current = now;
        void onActivity();
      }
    };
    const events = ["pointerdown", "keydown", "touchstart", "wheel"] as const;
    for (const e of events) window.addEventListener(e, activity);
    const timer = setInterval(async () => {
      if (Date.now() - lastActivity.current < UHS_LOCK_AFTER_MS) return;
      lastActivity.current = Date.now();
      await onLock();
      router.refresh();
    }, IDLE_CHECK_MS);
    return () => {
      for (const e of events) window.removeEventListener(e, activity);
      clearInterval(timer);
    };
  }, [locks, onLock, onActivity, router]);

  return (
    <Box>
      <Box
        px="sm"
        py={6}
        style={{
          borderBottom: "1px solid var(--mantine-color-default-border)",
        }}
        className="no-print"
      >
        <Group justify="space-between" wrap="nowrap" gap="xs">
          {props.back && (
            <Button
              component={Link}
              href={props.back.href}
              size="xs"
              variant="default"
              leftSection={<IconArrowLeft size={16} />}
              style={{ flexShrink: 0 }}
            >
              {props.back.label}
            </Button>
          )}
          <Box style={{ minWidth: 0, flex: 1 }}>
            <Text size="sm" fw={600} truncate>
              {props.deviceLabel}
              {props.operator ? ` · ${props.operator}` : ""}
            </Text>
            <Text size="xs" c="dimmed" truncate>
              {props.frameOperationName}
            </Text>
          </Box>
          <Group gap="xs" wrap="nowrap">
            {!connected && (
              <Badge color="orange" variant="light">
                offline
              </Badge>
            )}
            {locks && (
              <Button
                size="xs"
                variant="light"
                onClick={async () => {
                  await onLock();
                  router.refresh();
                }}
              >
                Sperren
              </Button>
            )}
          </Group>
        </Group>
      </Box>
      <Container size="md" px="sm" py="md">
        {props.children}
      </Container>
    </Box>
  );
}
