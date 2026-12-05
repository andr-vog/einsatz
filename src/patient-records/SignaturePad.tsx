"use client";

import { Box, Button, Group, Image, Modal, Stack, Text } from "@mantine/core";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import type { SignatureValue } from "./record-values";

const WIDTH = 600;
const HEIGHT = 220;

/**
 * Eine Unterschrift am Gerät (Entscheidung 6): mit Finger oder Stift auf
 * einer Fläche, als PNG übernommen und so fest im Protokoll gespeichert.
 * Zeit und Urheber hält der Änderungsverlauf des Protokolls fest.
 */
export function SignatureField({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: SignatureValue | null;
  onChange: (value: SignatureValue | null) => void;
  disabled?: boolean;
}) {
  const [opened, setOpened] = useState(false);
  return (
    <Stack gap={4}>
      <Text size="sm" fw={500}>
        {label}
      </Text>
      {value ? (
        <Group gap="xs" align="flex-end">
          <Box bg="white" style={{ border: "1px solid #ccc", borderRadius: 4 }}>
            <Image
              src={value.image}
              alt={`Unterschrift: ${label}`}
              h={80}
              w="auto"
              fit="contain"
            />
          </Box>
          {!disabled && (
            <Button
              size="xs"
              variant="subtle"
              color="gray"
              onClick={() => onChange(null)}
            >
              Entfernen
            </Button>
          )}
        </Group>
      ) : (
        <Button
          variant="default"
          onClick={() => setOpened(true)}
          disabled={disabled}
          style={{ alignSelf: "flex-start" }}
        >
          Unterschreiben
        </Button>
      )}
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title={label}
        size="xl"
      >
        {opened && (
          <SignaturePad
            onDone={(signature) => {
              onChange(signature);
              setOpened(false);
            }}
          />
        )}
      </Modal>
    </Stack>
  );
}

/** Die Fläche zum Unterschreiben mit „Neu“ und „Übernehmen“. */
export function SignaturePad({
  onDone,
}: {
  onDone: (signature: SignatureValue) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.lineWidth = 3;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#000000";
  }, []);

  const point = (event: PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * WIDTH,
      y: ((event.clientY - rect.top) / rect.height) * HEIGHT,
    };
  };

  const clear = () => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    setEmpty(true);
  };

  return (
    <Stack gap="sm">
      <Box
        component="canvas"
        ref={canvas}
        width={WIDTH}
        height={HEIGHT}
        aria-label="Unterschriftsfeld"
        style={{
          width: "100%",
          aspectRatio: `${WIDTH} / ${HEIGHT}`,
          border: "1px solid #999",
          borderRadius: 4,
          touchAction: "none",
          background: "#fff",
        }}
        onPointerDown={(event: PointerEvent<HTMLCanvasElement>) => {
          const context = canvas.current?.getContext("2d");
          if (!context) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          drawing.current = true;
          const { x, y } = point(event);
          context.beginPath();
          context.moveTo(x, y);
          context.lineTo(x + 0.1, y + 0.1);
          context.stroke();
          setEmpty(false);
        }}
        onPointerMove={(event: PointerEvent<HTMLCanvasElement>) => {
          if (!drawing.current) return;
          const context = canvas.current?.getContext("2d");
          if (!context) return;
          const { x, y } = point(event);
          context.lineTo(x, y);
          context.stroke();
        }}
        onPointerUp={() => {
          drawing.current = false;
        }}
        onPointerLeave={() => {
          drawing.current = false;
        }}
      />
      <Group justify="space-between">
        <Button variant="default" onClick={clear}>
          Neu
        </Button>
        <Button
          disabled={empty}
          onClick={() => {
            const image = canvas.current?.toDataURL("image/png");
            if (image) onDone({ image });
          }}
        >
          Übernehmen
        </Button>
      </Group>
    </Stack>
  );
}
