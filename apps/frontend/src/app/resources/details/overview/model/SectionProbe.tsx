import type { ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { serializeState } from './serializeState';
import type { OverviewSectionDef, SectionState } from './types';

interface SectionProbeProps {
  def: OverviewSectionDef & Required<Pick<OverviewSectionDef, 'useSection'>>;
  context: ResourceSlotContext;
  onState: (key: string, state: SectionState | null) => void;
}

/** Runs one section's hook and reports what changed. One component per section keeps the rules of hooks. */
export function SectionProbe({ def, context, onState }: Readonly<SectionProbeProps>) {
  const state = def.useSection(context);
  const reported = useRef<string | null>(null);

  useLayoutEffect(() => {
    const signature = serializeState(state);
    if (signature === reported.current) return;
    reported.current = signature;
    onState(def.key, state);
  });

  useEffect(
    () => () => {
      reported.current = null;
      onState(def.key, null);
    },
    [def.key, onState],
  );

  return null;
}
