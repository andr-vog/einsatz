import { Container, Stack, Title } from "@mantine/core";
import { notFound } from "next/navigation";
import { BackLink } from "@/app/BackLink";
import { isProtocolKind } from "@/patient-records/field-catalog";
import { requireRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { readPatientRecordTemplate } from "@/server/patient-records/templates";
import {
  discardTemplateDraftAction,
  publishTemplateAction,
  saveTemplateDraftAction,
} from "../actions";
import { TemplateEditor } from "../TemplateEditor";

/** Bearbeitet die Vorlage einer Protokollart, nur für Admins. */
export default async function PatientRecordTemplatePage({
  params,
}: {
  params: Promise<{ art: string }>;
}) {
  await requireRight("einstellungen-ändern");
  const { art } = await params;
  if (!isProtocolKind(art)) notFound();
  const template = await readPatientRecordTemplate(getDb(), art);
  return (
    <Container size="md" py="lg">
      <Stack>
        <BackLink href="/admin/patientenprotokoll" label="Patientenprotokoll" />
        <Title order={2}>Vorlage {template.label}</Title>
        <TemplateEditor
          // Nach dem Speichern oder Veröffentlichen neu aus dem Server-Stand.
          key={`${template.version}-${template.draftUpdatedAt.toISOString()}`}
          draft={template.draft}
          draftChanged={template.draftChanged}
          versions={template.versions}
          onSave={saveTemplateDraftAction.bind(null, art)}
          onPublish={publishTemplateAction.bind(null, art)}
          onDiscard={discardTemplateDraftAction.bind(null, art)}
        />
      </Stack>
    </Container>
  );
}
