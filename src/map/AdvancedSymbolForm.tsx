"use client";

import {
  Button,
  Group,
  Image,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import {
  einheiten,
  fachaufgaben,
  funktionen,
  grundzeichen,
  organisationen,
  symbole,
  verwaltungsstufen,
} from "@taktische-zeichen/core";
import { useState } from "react";
import {
  MAX_COMPOSITION_FIELD_LENGTH,
  MAX_KURZBEZEICHNUNG_LENGTH,
  type SymbolComposition,
} from "./composition";
import { hasTacticalSign, renderSymbolDataUrl } from "./tactical-symbol";

export interface AdvancedSymbolFormProps {
  initial?: SymbolComposition;
  submitLabel: string;
  onSubmit: (composition: SymbolComposition) => void;
  busy?: boolean;
}

// Mantines Combobox hält die Optionen geschlossener Dropdowns sonst im DOM –
// bei sieben Achsen fast 200 Optionen, die das Öffnen des Formulars bremsen.
const comboboxProps = { keepMounted: false };

const options = (list: ReadonlyArray<{ id: string; label: string }>) =>
  list.map((x) => ({ value: x.id, label: x.label }));

// Progressive Offenlegung mit sinnvollen Defaults; übrige Achsen optional.
const DEFAULTS: SymbolComposition = {
  organisation: "hilfsorganisation",
  grundzeichen: "taktische-formation",
};

export function AdvancedSymbolForm({
  initial,
  submitLabel,
  onSubmit,
  busy = false,
}: AdvancedSymbolFormProps) {
  // Defaults nur beim Zusammensetzen (kein `initial`); beim Bearbeiten die
  // vorhandene Komposition unverändert übernehmen (keine Feldfarbe unterschieben).
  const [composition, setComposition] = useState<SymbolComposition>(
    initial ?? DEFAULTS,
  );

  // Ohne taktisches Zeichen steht nur die Bezeichnung als Kasten auf der
  // Karte; die Achsen bleiben gemerkt, falls es sich jemand anders überlegt.
  const [withoutSign, setWithoutSign] = useState(
    initial !== undefined && !hasTacticalSign(initial),
  );
  const submitted: SymbolComposition = withoutSign
    ? composition.text
      ? { text: composition.text }
      : {}
    : composition;
  const preview = withoutSign ? null : renderSymbolDataUrl(composition);

  const setAxis = (key: keyof SymbolComposition) => (value: string | null) =>
    setComposition((c) => ({ ...c, [key]: value || undefined }));

  return (
    <Stack>
      <Group justify="center" mih={64}>
        {preview ? (
          <Image alt="Vorschau" src={preview} w={64} h={64} fit="contain" />
        ) : (
          <Text size="sm" c="dimmed">
            Ohne taktisches Zeichen: Die Bezeichnung steht als Kasten auf der
            Karte.
          </Text>
        )}
      </Group>
      <TextInput
        label="Bezeichnung"
        maxLength={MAX_COMPOSITION_FIELD_LENGTH}
        value={composition.text ?? ""}
        onChange={(e) => {
          const value = e.currentTarget.value;
          setComposition((c) => ({ ...c, text: value || undefined }));
        }}
      />
      <Switch
        label="Ohne taktisches Zeichen"
        checked={withoutSign}
        onChange={(e) => setWithoutSign(e.currentTarget.checked)}
      />
      <Select
        disabled={withoutSign}
        comboboxProps={comboboxProps}
        label="Organisation"
        data={options(organisationen)}
        value={composition.organisation ?? null}
        onChange={setAxis("organisation")}
      />
      <TextInput
        disabled={withoutSign}
        label="Organisationsname"
        description="Am Zeichen unten rechts, z. B. DRK"
        maxLength={MAX_COMPOSITION_FIELD_LENGTH}
        value={composition.organisationsname ?? ""}
        onChange={(e) => setAxis("organisationsname")(e.currentTarget.value)}
      />
      <Select
        disabled={withoutSign}
        comboboxProps={comboboxProps}
        label="Grundzeichen"
        data={options(grundzeichen)}
        value={composition.grundzeichen ?? null}
        onChange={setAxis("grundzeichen")}
        searchable
      />
      <Select
        disabled={withoutSign}
        comboboxProps={comboboxProps}
        label="Fachaufgabe"
        data={options(fachaufgaben)}
        value={composition.fachaufgabe ?? null}
        onChange={setAxis("fachaufgabe")}
        clearable
        searchable
      />
      <TextInput
        disabled={withoutSign}
        label="Kurzbezeichnung im Zeichen"
        description="Oben links im Zeichen, z. B. RTW, ELW 1, SEG (nicht bei Stellen und Personen)"
        maxLength={MAX_KURZBEZEICHNUNG_LENGTH}
        value={composition.kurzbezeichnung ?? ""}
        onChange={(e) => setAxis("kurzbezeichnung")(e.currentTarget.value)}
      />
      <Select
        disabled={withoutSign}
        comboboxProps={comboboxProps}
        label="Größenordnung"
        data={options(einheiten)}
        value={composition.einheit ?? null}
        onChange={setAxis("einheit")}
        clearable
      />
      <Select
        disabled={withoutSign}
        comboboxProps={comboboxProps}
        label="Verwaltungsstufe"
        data={options(verwaltungsstufen)}
        value={composition.verwaltungsstufe ?? null}
        onChange={setAxis("verwaltungsstufe")}
        clearable
      />
      <Select
        disabled={withoutSign}
        comboboxProps={comboboxProps}
        label="Funktion"
        data={options(funktionen)}
        value={composition.funktion ?? null}
        onChange={setAxis("funktion")}
        clearable
      />
      <Select
        disabled={withoutSign}
        comboboxProps={comboboxProps}
        label="Symbol"
        data={options(symbole)}
        value={composition.symbol ?? null}
        onChange={setAxis("symbol")}
        clearable
        searchable
      />
      <Group justify="flex-end">
        <Button
          onClick={() => onSubmit(submitted)}
          loading={busy}
          disabled={busy}
        >
          {submitLabel}
        </Button>
      </Group>
    </Stack>
  );
}
