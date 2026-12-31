// Interactive choice of what `pnpm serve --tui` starts besides the API and frontend.

import { Box, Text, render, useInput } from 'ink';
import React, { useState } from 'react';
import type { Features } from '../lib/dev-serve-features.mts';

const h = React.createElement;

interface Choice {
  id: string;
  label: string;
}

export function choicesFor(plugins: string[]): Choice[] {
  return [
    { id: 'kiosk', label: 'Companion (kiosk) installers' },
    { id: 'attractap', label: 'Attractap firmware' },
    { id: 'matter', label: 'Matter sidecar (also installs the Matter plugin)' },
    { id: 'slicer', label: 'Slicer sidecar (also installs the 3D Printers plugin)' },
    { id: 'wago-runtime', label: 'Rebuild the WAGO CC100 runtime (needs Docker, also installs the WAGO plugin)' },
    ...plugins.map((name) => ({ id: `plugin:${name}`, label: `Plugin: ${name}` })),
  ];
}

export function featuresToIds(features: Features): string[] {
  return [
    ...(features.kiosk ? ['kiosk'] : []),
    ...(features.attractap ? ['attractap'] : []),
    ...(features.matter ? ['matter'] : []),
    ...(features.slicer ? ['slicer'] : []),
    ...(features.wagoRuntime ? ['wago-runtime'] : []),
    ...features.plugins.map((name) => `plugin:${name}`),
  ];
}

export function idsToFeatures(ids: Iterable<string>): Features {
  const selected = [...ids];
  return {
    kiosk: selected.includes('kiosk'),
    attractap: selected.includes('attractap'),
    matter: selected.includes('matter'),
    slicer: selected.includes('slicer'),
    wagoRuntime: selected.includes('wago-runtime'),
    plugins: selected
      .filter((id) => id.startsWith('plugin:'))
      .map((id) => id.slice('plugin:'.length))
      .sort(),
  };
}

export function FeaturePicker({
  choices,
  initial,
  onConfirm,
  onCancel,
}: {
  choices: Choice[];
  initial: string[];
  onConfirm: (ids: string[]) => void;
  onCancel: () => void;
}) {
  const [cursor, setCursor] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(initial));

  useInput((input, key) => {
    if (key.upArrow) setCursor((prev) => (prev === 0 ? choices.length - 1 : prev - 1));
    if (key.downArrow) setCursor((prev) => (prev === choices.length - 1 ? 0 : prev + 1));
    if (key.return) onConfirm([...selected]);
    if (key.escape || input === 'q') onCancel();
    if (input === ' ') {
      const id = choices[cursor].id;
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    }
    if (input === 'a') {
      setSelected((prev) => (prev.size === choices.length ? new Set() : new Set(choices.map((choice) => choice.id))));
    }
  });

  return h(
    Box,
    { flexDirection: 'column' },
    h(Text, null, 'What should start with the API and frontend?'),
    ...choices.map((choice, idx) =>
      h(
        Text,
        { key: choice.id, color: idx === cursor ? 'cyan' : undefined },
        `${idx === cursor ? '> ' : '  '}${selected.has(choice.id) ? '[x]' : '[ ]'} ${choice.label}`,
      ),
    ),
    h(Text, { dimColor: true }, 'Space toggle, "a" toggle all, Enter start, q/Esc cancel'),
  );
}

/** Asks which features to start. Resolves undefined when the user cancels. */
export async function pickFeatures(plugins: string[], initial: Features): Promise<Features | undefined> {
  let result: Features | undefined;
  // Input only arrives after render returns, so `instance` is set whenever `finish` runs.
  const finish = (features: Features | undefined) => {
    result = features;
    instance.unmount();
  };
  const instance = render(
    h(FeaturePicker, {
      choices: choicesFor(plugins),
      initial: featuresToIds(initial),
      onConfirm: (ids: string[]) => finish(idsToFeatures(ids)),
      onCancel: () => finish(undefined),
    }),
  );
  await instance.waitUntilExit();
  return result;
}
