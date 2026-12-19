"use client";

import { Button, Group, Stack, Textarea } from "@mantine/core";
import { IconArrowsUpDown } from "@tabler/icons-react";
import {
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { ErrorAlert } from "@/app/ErrorAlert";
import { IconButton } from "@/app/IconButton";
import {
  EntryChannelSelect,
  EntryRouteField,
  isSubmitShortcut,
} from "@/journal/EntryRouteFields";
import type { EntryContent, EntryRoute, LastUsed } from "@/journal/entry-route";

/** Von, An und Weg, die das Formular übernehmen soll; `seq` zählt jede Bitte. */
export interface PresetRoute {
  route: EntryRoute;
  seq: number;
}

/**
 * Text, Von, An und Weg eines Eintrags, für einen neuen Eintrag wie für eine
 * Korrektur. Nach dem Speichern sind Text, Von und An leer für den nächsten
 * Eintrag; der Weg bleibt.
 */
export function EntryForm({
  label,
  placeholder,
  hint,
  textRef,
  initial,
  compact = false,
  correspondents,
  lastUsed,
  presetChannel,
  presetRoute,
  submitLabel,
  onSubmit,
  onCancel,
  error,
  onDismissError,
}: {
  /** Das unsichtbare Label des Textfelds. */
  label: string;
  placeholder?: string;
  /** Ein dauerhafter, leiser Hinweis unter dem Textfeld. */
  hint?: string;
  textRef?: Ref<HTMLTextAreaElement>;
  initial: EntryContent;
  /** Kleine Weg-Auswahl und Knöpfe, damit sie im schmaleren Eintrag in eine Zeile passen. */
  compact?: boolean;
  correspondents: string[];
  /** Ordnet die Chips von Von und An, die zuletzt benutzten vorne. */
  lastUsed: { sender: LastUsed; recipient: LastUsed };
  /**
   * Ersetzt den Weg aus `initial`, auch wenn er sich später ändert, solange die
   * Weg-Auswahl nicht bedient wurde.
   */
  presetChannel?: string | null;
  /**
   * Ersetzt Von, An und Weg bei jeder neuen Bitte, etwa „Antworten“ an einem
   * Eintrag, und setzt den Fokus ins Textfeld; der Text bleibt.
   */
  presetRoute?: PresetRoute;
  submitLabel: string;
  /** Liefert, ob gespeichert wurde. */
  onSubmit: (content: EntryContent) => Promise<boolean>;
  onCancel?: () => void;
  /** Warum das letzte Speichern scheiterte; steht über Weg und Knöpfen. */
  error: string | null;
  onDismissError: () => void;
}) {
  const [text, setText] = useState(initial.text);
  const [route, setRoute] = useState<EntryRoute>({
    sender: initial.sender,
    recipient: initial.recipient,
    channel: initial.channel,
  });
  const ownTextRef = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(textRef, () => ownTextRef.current as HTMLTextAreaElement);
  const channelChosen = useRef(false);
  // Ein Ref, weil ein zweites Abschicken vor dem nächsten Render ankommen kann.
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const size = compact ? "xs" : "sm";

  useEffect(() => {
    if (presetChannel === undefined || channelChosen.current) return;
    setRoute((current) => ({ ...current, channel: presetChannel }));
  }, [presetChannel]);

  const presetSeq = presetRoute?.seq;
  // biome-ignore lint/correctness/useExhaustiveDependencies: nur bei einer neuen Bitte, nicht bei jeder neuen Objektreferenz
  useEffect(() => {
    if (!presetRoute) return;
    channelChosen.current = true;
    setRoute(presetRoute.route);
    ownTextRef.current?.focus();
  }, [presetSeq]);

  /** `chosen` ist, was ein Feld beim Abschicken noch übernimmt. */
  const submit = async (chosen: Partial<EntryRoute> = {}) => {
    const trimmed = text.trim();
    if (!trimmed || saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      if (!(await onSubmit({ text: trimmed, ...route, ...chosen }))) return;
    } finally {
      saving.current = false;
      setBusy(false);
    }
    setText("");
    setRoute((current) => ({ ...current, sender: null, recipient: null }));
  };

  return (
    <Stack gap="xs">
      <EntryRouteField
        label="Von"
        value={route.sender}
        onChange={(sender) => setRoute({ ...route, sender })}
        options={correspondents}
        lastUsed={lastUsed.sender}
        onSubmit={(sender) => submit({ sender })}
      />
      <EntryRouteField
        label="An"
        value={route.recipient}
        onChange={(recipient) => setRoute({ ...route, recipient })}
        options={correspondents}
        lastUsed={lastUsed.recipient}
        onSubmit={(recipient) => submit({ recipient })}
        action={
          <IconButton
            label="Von und An tauschen"
            variant="subtle"
            color="gray"
            size="sm"
            onClick={() =>
              setRoute({
                ...route,
                sender: route.recipient,
                recipient: route.sender,
              })
            }
          >
            <IconArrowsUpDown size={16} />
          </IconButton>
        }
      />
      <Textarea
        ref={ownTextRef}
        aria-label={label}
        value={text}
        onChange={(e) => setText(e.currentTarget.value)}
        onKeyDown={submitOnCtrlEnter(submit)}
        placeholder={placeholder}
        readOnly={busy}
        description={hint}
        inputWrapperOrder={["input", "description"]}
      />
      <ErrorAlert error={error} onClose={onDismissError} />
      {/* gap="sm": Neben dem 150 px breiten Freitext-Weg bleibt „Eintrag
          hinzufügen" bei 360 px ungekürzt. Passen die Knöpfe nicht daneben,
          etwa neben dem Freitext-Weg einer Korrektur, rutschen sie in die
          nächste Zeile. */}
      <Group justify="space-between" gap={compact ? "xs" : "sm"}>
        <EntryChannelSelect
          size={size}
          value={route.channel}
          onChange={(channel) => {
            channelChosen.current = true;
            setRoute({ ...route, channel });
          }}
          onKeyDown={submitOnCtrlEnter(submit)}
        />
        <Group gap="xs" wrap="nowrap">
          <Button size={size} loading={busy} onClick={() => submit()}>
            {submitLabel}
          </Button>
          {onCancel && (
            <Button size={size} variant="subtle" onClick={onCancel}>
              Abbrechen
            </Button>
          )}
        </Group>
      </Group>
    </Stack>
  );
}

/** Strg/⌘+Enter schickt das Eingabefeld ab. */
const submitOnCtrlEnter =
  (submit: () => Promise<void>) => (e: React.KeyboardEvent) => {
    if (isSubmitShortcut(e)) {
      e.preventDefault();
      void submit();
    }
  };
