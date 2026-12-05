"use client";

import { Badge, Button, Group, Stack } from "@mantine/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFrameOperationEvents } from "@/map/useFrameOperationEvents";
import { HandoverSummary, RecordView } from "./RecordView";
import type { RecordData } from "./record-data";

/**
 * Ein Protokoll, wie Führung und ELW es mitlesen: live, oben die
 * Kurzübersicht für die Voranmeldung im Krankenhaus.
 */
export function RecordLiveView({
  frameOperationId,
  data,
  now,
  eventsHook = useFrameOperationEvents,
}: {
  frameOperationId: string;
  data: RecordData;
  now: string;
  /** Für Tests: ersetzt die Live-Verbindung. */
  eventsHook?: typeof useFrameOperationEvents;
}) {
  const router = useRouter();
  const { connected } = eventsHook(
    `/rahmeneinsaetze/${frameOperationId}/events`,
    () => router.refresh(),
  );
  return (
    <Stack gap="md">
      <Group justify="space-between" className="no-print">
        <Button
          variant="default"
          component={Link}
          href={`/rahmeneinsaetze/${frameOperationId}/patienten`}
        >
          Alle Protokolle
        </Button>
        {!connected && (
          <Badge color="orange" variant="light">
            offline
          </Badge>
        )}
      </Group>
      <HandoverSummary data={data} now={new Date(now)} />
      <RecordView data={data} variant="voll" now={new Date(now)} />
    </Stack>
  );
}
