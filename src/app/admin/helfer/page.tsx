import { Anchor, Container, Stack, Text } from "@mantine/core";
import { BackLink } from "@/app/BackLink";
import { requireRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { listHelfer } from "@/server/helfer/helfer";
import { registrationUnits } from "@/server/helfer/registration";
import { mailAvailable } from "@/server/mail/smtp-config";
import {
  createHelferAction,
  createInvitationAction,
  importHelferAction,
  mailInvitationAction,
  setHelferActiveAction,
  updateHelferAction,
} from "./actions";
import { type HelferItem, HelferPanel } from "./HelferPanel";

/** Helfer vorab anlegen und einladen: für Admin und Führung (Spezifikation 24). */
export default async function HelferPage() {
  const user = await requireRight("helfer-verwalten");
  const db = getDb();
  const helfer: HelferItem[] = (await listHelfer(db)).map((h) => ({
    ...h,
    invitationUntil: h.invitationUntil?.toISOString() ?? null,
  }));
  return (
    <Container size="md" py="lg">
      <Stack>
        <BackLink
          href={user.role === "admin" ? "/admin" : "/uebersicht"}
          label={user.role === "admin" ? "Datenversorgung" : "Lageführung"}
        />
        <HelferPanel
          helfer={helfer}
          units={await registrationUnits(db)}
          mailAvailable={mailAvailable()}
          onCreate={createHelferAction}
          onImport={importHelferAction}
          onUpdate={updateHelferAction}
          onSetActive={setHelferActiveAction}
          onInvite={createInvitationAction}
          onMailInvitation={mailInvitationAction}
        />
        {user.role === "admin" && (
          <Text size="sm" c="dimmed">
            Konten für Admin, Führung und Geräte stehen in der{" "}
            <Anchor href="/admin/users">Nutzerverwaltung</Anchor>.
          </Text>
        )}
      </Stack>
    </Container>
  );
}
