"use client";

import { TagsInput, Text, Textarea, TextInput } from "@mantine/core";
import { useEffect, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";

/** Was der Versand-Dialog an die Action schickt. */
export interface ArchiveMailInput {
  recipients: string[];
  subject: string;
  text: string;
}

/** Vorbelegte Empfänger (die des letzten Versands) und alle bisherigen als Vorschläge. */
export interface ArchiveMailPresetView {
  recipients: string[];
  suggestions: string[];
}

export const archiveMailSubject = (number: string, name: string) =>
  `Einsatzarchiv ${number} ${name}`;

export const archiveMailText = (number: string, name: string) =>
  `Guten Tag,

im Anhang das Archiv (PDF/A) des abgeschlossenen Rahmeneinsatzes „${name}“ (${number}) mit Einsatztagebuch und technischem Einsatzprotokoll.

Mit freundlichen Grüßen`;

/**
 * „Archiv per E-Mail senden“ (Spezifikation 11): Empfänger, Betreff und Text
 * vorbelegt, das Archiv-PDF als Anhang. Öffnet sich nach dem Abschluss und
 * lässt sich überspringen; der Versand geht später aus dem Menü erneut.
 */
export function ArchiveMailDialog({
  opened,
  onClose,
  number,
  name,
  preset,
  onSend,
}: {
  opened: boolean;
  onClose: () => void;
  number: string;
  name: string;
  preset: ArchiveMailPresetView;
  onSend: (mail: ArchiveMailInput) => Promise<ActionResult>;
}) {
  const [recipients, setRecipients] = useState(preset.recipients);
  const [subject, setSubject] = useState(() =>
    archiveMailSubject(number, name),
  );
  const [text, setText] = useState(() => archiveMailText(number, name));

  // Jedes Öffnen beginnt mit der Vorbelegung.
  useEffect(() => {
    if (!opened) return;
    setRecipients(preset.recipients);
    setSubject(archiveMailSubject(number, name));
    setText(archiveMailText(number, name));
  }, [opened, preset.recipients, number, name]);

  return (
    <ConfirmationModal
      opened={opened}
      onClose={onClose}
      title="Archiv per E-Mail senden"
      confirmLabel="Senden"
      confirmColor="blue"
      onConfirm={() => onSend({ recipients, subject, text })}
    >
      <TagsInput
        label="Empfänger"
        description="Mehrere Adressen mit Enter, Komma oder Leerzeichen trennen."
        data={preset.suggestions}
        value={recipients}
        onChange={setRecipients}
        splitChars={[",", ";", " "]}
        clearable
      />
      <TextInput
        label="Betreff"
        value={subject}
        onChange={(event) => setSubject(event.currentTarget.value)}
        maxLength={200}
      />
      <Textarea
        label="Text"
        value={text}
        onChange={(event) => setText(event.currentTarget.value)}
        rows={7}
      />
      <Text size="sm" c="dimmed">
        Anhang: das Archiv-PDF mit ETB und technischem Einsatzprotokoll.
        Patientenprotokolle gehen nicht per E-Mail. Der Versand steht im
        technischen Einsatzprotokoll.
      </Text>
    </ConfirmationModal>
  );
}
