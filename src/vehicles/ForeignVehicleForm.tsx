"use client";

import {
  Autocomplete,
  Button,
  Group,
  Image,
  NumberInput,
  Paper,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { type FormEvent, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import { AdvancedSymbolForm } from "@/map/AdvancedSymbolForm";
import type { SymbolComposition } from "@/map/composition";
import { hasTacticalSign, renderSymbolDataUrl } from "@/map/tactical-symbol";
import type { Crew } from "@/masterdata/master-data";

/** Ein Fremdfahrzeug, wie es eingesetzt wird: alles, was sonst die Stammdaten liefern. */
export interface ForeignVehicleValues {
  callSign: string;
  vehicleType: string;
  organizationalUnitName: string | null;
  composition: SymbolComposition | null;
  crew: Crew;
}

export interface ForeignVehicleFormProps {
  /** Vorschläge: die aktiven Fahrzeugarten der Stammdaten; frei ergänzbar. */
  vehicleTypes: string[];
  /** Vorschläge: die aktiven Gliederungen; frei ergänzbar. */
  organizationalUnitNames: string[];
  submitLabel: string;
  onSubmit: (values: ForeignVehicleValues) => Promise<ActionResult>;
  /** Nach Erfolg, etwa zum Schließen. */
  onDone: () => void;
}

const CREW_FIELDS = [
  ["leaders", "F"],
  ["subLeaders", "UF"],
  ["crew", "E"],
] as const;

/**
 * Erfasst ein Fremdfahrzeug, das nur in diesem Rahmeneinsatz fährt:
 * Funkrufname, Fahrzeugart, Organisation, Besatzung und auf Wunsch ein
 * taktisches Zeichen. In die Stammdaten kommt es nicht.
 */
export function ForeignVehicleForm({
  vehicleTypes,
  organizationalUnitNames,
  submitLabel,
  onSubmit,
  onDone,
}: ForeignVehicleFormProps) {
  const [callSign, setCallSign] = useState("");
  const [vehicleType, setVehicleType] = useState("");
  const [unit, setUnit] = useState("");
  const [crew, setCrew] = useState<Crew>({
    leaders: 0,
    subLeaders: 0,
    crew: 0,
  });
  const [composition, setComposition] = useState<SymbolComposition | null>(
    null,
  );
  const [composing, setComposing] = useState(false);
  const [incomplete, setIncomplete] = useState(false);
  const submit = useActionRunner();

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!callSign.trim() || !vehicleType.trim()) {
      setIncomplete(true);
      return;
    }
    setIncomplete(false);
    const result = await submit.run(() =>
      onSubmit({
        callSign: callSign.trim(),
        vehicleType: vehicleType.trim(),
        organizationalUnitName: unit.trim() || null,
        composition,
        crew,
      }),
    );
    if (result && !result.error) onDone();
  };

  return (
    <form aria-label="Fremdfahrzeug" onSubmit={send} noValidate>
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          Nur für diesen Rahmeneinsatz, ohne Eintrag in den Stammdaten. Danach
          wie jedes eingesetzte Fahrzeug nutzbar.
        </Text>
        <TextInput
          label="Funkrufname"
          value={callSign}
          onChange={(e) => setCallSign(e.currentTarget.value)}
          error={incomplete && !callSign.trim()}
          data-autofocus
        />
        <Autocomplete
          label="Fahrzeugart"
          value={vehicleType}
          onChange={setVehicleType}
          data={vehicleTypes}
          error={incomplete && !vehicleType.trim()}
          comboboxProps={{ withinPortal: false }}
        />
        <Autocomplete
          label="Organisation / Einheit"
          placeholder="z. B. FF Remseck, ASB Stuttgart"
          value={unit}
          onChange={setUnit}
          data={organizationalUnitNames}
          comboboxProps={{ withinPortal: false }}
        />
        <Group grow gap="xs">
          {CREW_FIELDS.map(([key, label]) => (
            <NumberInput
              key={key}
              label={label}
              min={0}
              max={99}
              allowDecimal={false}
              allowNegative={false}
              value={crew[key]}
              onChange={(value) =>
                setCrew((before) => ({
                  ...before,
                  [key]: typeof value === "number" ? value : 0,
                }))
              }
            />
          ))}
        </Group>
        <Group>
          {composition && (
            <Image
              alt="Taktisches Zeichen"
              src={renderSymbolDataUrl(composition) ?? undefined}
              w={40}
              h={40}
            />
          )}
          {!composing && (
            <Button variant="light" onClick={() => setComposing(true)}>
              Taktisches Zeichen festlegen
            </Button>
          )}
          {composition && (
            <Button
              variant="subtle"
              color="gray"
              onClick={() => setComposition(null)}
            >
              Zeichen entfernen
            </Button>
          )}
        </Group>
        {composing && (
          // Im Dialog selbst statt in einem zweiten: Escape schlösse sonst
          // beide und verwürfe die Eingaben.
          <Paper
            withBorder
            p="sm"
            aria-label="Taktisches Zeichen"
            component="section"
          >
            <AdvancedSymbolForm
              initial={composition ?? undefined}
              submitLabel="Zeichen übernehmen"
              onSubmit={(value) => {
                // Ohne taktisches Zeichen hat das Fahrzeug eben keines.
                setComposition(hasTacticalSign(value) ? value : null);
                setComposing(false);
              }}
            />
          </Paper>
        )}
        {incomplete && (
          <Text size="sm" c="red">
            Funkrufname und Fahrzeugart angeben.
          </Text>
        )}
        <ErrorAlert
          error={submit.error}
          onClose={() => submit.setError(null)}
        />
        <Group justify="flex-end">
          <Button type="submit" loading={submit.busy}>
            {submitLabel}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
