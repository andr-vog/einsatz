"use client";

import {
  Button,
  Group,
  Paper,
  Stack,
  TagsInput,
  Text,
  Textarea,
  TextInput,
  Title,
} from "@mantine/core";
import { useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import {
  DECLARATION_TEXT_LABELS,
  DECLARATION_TEXTS,
  type DeclarationText,
} from "@/patient-records/field-catalog";
import type { PatientStatistics } from "@/patient-records/template";
import { formatBerlinShort } from "@/time/berlin-clock";

export interface PatientRecordSettingsPanelProps {
  organization: string;
  statistics: PatientStatistics;
  texts: Record<
    DeclarationText,
    { version: number; body: string; createdAt: Date; createdBy: string }
  >;
  onSetOrganization: (name: string) => Promise<ActionResult>;
  onSaveText: (kind: DeclarationText, body: string) => Promise<ActionResult>;
  onSetStatistics: (statistics: PatientStatistics) => Promise<ActionResult>;
}

/**
 * Was alle Protokollvorlagen teilen: Organisation, Erklärungstexte mit
 * Fassung und die Werte der Statistik. Jede Änderung veröffentlicht die
 * betroffenen Vorlagen neu, damit ein Protokoll festhält, was galt.
 */
export function PatientRecordSettingsPanel(
  props: PatientRecordSettingsPanelProps,
) {
  return (
    <Stack>
      <OrganizationForm {...props} />
      <Paper withBorder p="md">
        <Stack>
          <div>
            <Title order={3}>Erklärungstexte</Title>
            <Text size="sm" c="dimmed">
              {"{Organisation}"} wird durch den Namen der Organisation ersetzt.
              Jede Änderung wird als neue Fassung gespeichert; ein Protokoll
              zeigt immer den Text, der beim Anlegen galt. Den Wortlaut prüft
              der Datenschutzbeauftragte.
            </Text>
          </div>
          {DECLARATION_TEXTS.map((kind) => (
            <TextForm key={kind} kind={kind} {...props} />
          ))}
        </Stack>
      </Paper>
      <StatisticsForm {...props} />
    </Stack>
  );
}

function OrganizationForm({
  organization,
  onSetOrganization,
}: PatientRecordSettingsPanelProps) {
  const [value, setValue] = useState(organization);
  const runner = useActionRunner();
  return (
    <Paper withBorder p="md">
      <Stack gap="xs">
        <Title order={3}>Organisation</Title>
        <TextInput
          label="Name der Organisation"
          description="Steht in den Erklärungstexten und ist im Feld „Organisation“ vorbelegt."
          value={value}
          onChange={(e) => setValue(e.currentTarget.value)}
        />
        <Group>
          <Button
            disabled={value.trim() === organization || runner.busy}
            onClick={() => void runner.run(() => onSetOrganization(value))}
          >
            Organisation speichern
          </Button>
        </Group>
        <ErrorAlert
          error={runner.error}
          onClose={() => runner.setError(null)}
        />
      </Stack>
    </Paper>
  );
}

function TextForm({
  kind,
  texts,
  onSaveText,
}: PatientRecordSettingsPanelProps & { kind: DeclarationText }) {
  const current = texts[kind];
  const [value, setValue] = useState(current.body);
  const runner = useActionRunner();
  const label = DECLARATION_TEXT_LABELS[kind];
  return (
    <Stack gap="xs">
      <Textarea
        label={label}
        description={`Fassung ${current.version} vom ${formatBerlinShort(current.createdAt)} (${current.createdBy})`}
        rows={4}
        value={value}
        onChange={(e) => setValue(e.currentTarget.value)}
      />
      <Group>
        <Button
          variant="default"
          disabled={value.trim() === current.body || runner.busy}
          onClick={() => void runner.run(() => onSaveText(kind, value))}
        >
          {`${label} als neue Fassung speichern`}
        </Button>
      </Group>
      <ErrorAlert error={runner.error} onClose={() => runner.setError(null)} />
    </Stack>
  );
}

function StatisticsForm({
  statistics,
  onSetStatistics,
}: PatientRecordSettingsPanelProps) {
  const [einsatzart, setEinsatzart] = useState(statistics.einsatzart);
  const [einsatzkriterien, setEinsatzkriterien] = useState(
    statistics.einsatzkriterien,
  );
  const runner = useActionRunner();
  const unchanged =
    JSON.stringify({ einsatzart, einsatzkriterien }) ===
    JSON.stringify(statistics);
  return (
    <Paper withBorder p="md">
      <Stack gap="xs">
        <Title order={3}>Statistik</Title>
        <Text size="sm" c="dimmed">
          Die Werte gelten für alle Vorlagen, damit die Auswertung je
          Rahmeneinsatz vergleichbar bleibt.
        </Text>
        <TagsInput
          label="Einsatzart"
          description="Genau ein Wert je Protokoll. Mit Enter übernehmen."
          value={einsatzart}
          onChange={setEinsatzart}
        />
        <TagsInput
          label="Einsatzkriterien"
          description="Mehrere Werte je Protokoll. Mit Enter übernehmen."
          value={einsatzkriterien}
          onChange={setEinsatzkriterien}
        />
        <Group>
          <Button
            disabled={unchanged || runner.busy}
            onClick={() =>
              void runner.run(() =>
                onSetStatistics({ einsatzart, einsatzkriterien }),
              )
            }
          >
            Statistik speichern
          </Button>
        </Group>
        <ErrorAlert
          error={runner.error}
          onClose={() => runner.setError(null)}
        />
      </Stack>
    </Paper>
  );
}
