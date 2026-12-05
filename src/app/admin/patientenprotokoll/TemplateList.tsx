"use client";

import { Anchor, Badge, Group, Paper, Stack, Text, Title } from "@mantine/core";
import Link from "next/link";
import type { ProtocolKind } from "@/patient-records/field-catalog";
import { formatBerlinShort } from "@/time/berlin-clock";

export interface TemplateListProps {
  templates: {
    kind: ProtocolKind;
    label: string;
    version: number;
    publishedAt: Date;
    publishedBy: string;
    draftChanged: boolean;
  }[];
}

/** Die Protokollvorlagen, je Protokollart eine, mit ihrer neuesten Fassung. */
export function TemplateList({ templates }: TemplateListProps) {
  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Title order={3}>Vorlagen</Title>
        {templates.map((t) => (
          <Group key={t.kind} justify="space-between">
            <Anchor
              component={Link}
              href={`/admin/patientenprotokoll/${t.kind}`}
            >
              {t.label}
            </Anchor>
            <Group gap="xs">
              {t.draftChanged && (
                <Badge color="yellow" variant="light">
                  Entwurf
                </Badge>
              )}
              <Text size="sm" c="dimmed">
                Fassung {t.version} · {formatBerlinShort(t.publishedAt)} ·{" "}
                {t.publishedBy}
              </Text>
            </Group>
          </Group>
        ))}
      </Stack>
    </Paper>
  );
}
