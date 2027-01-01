// What changing one of the settings does to the others. Used by ProjectEditor.
import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { NOTHING_DROPPED, pinned, withNozzle, withProcess } from '../../../shared/slicer/choices';
import type { PlateType } from '../../../shared/slicer/options';
import type { NozzleProfiles, Quality, SliceChoices, SlicerContext, Strength } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { useStable } from '../shared/useStable';
import { profilesQuery } from './profilesQuery';

export interface ChoiceActions {
  plate: (plate: PlateType) => void;
  nozzle: (key: string) => void;
  /** The profiles of the nozzle chosen last are still read. */
  isChangingNozzle: boolean;
  quality: (quality: Quality) => void;
  strength: (strength: Strength) => void;
  supports: (supports: boolean) => void;
  filament: (place: string, key: string) => void;
  /** Null: the one of the quality. */
  process: (key: string | null) => void;
  /** Undefined takes the change back. */
  option: (key: string, value: string | number | undefined) => void;
  resetOptions: () => void;
}

export function useChoiceActions({
  context,
  profiles,
  choices,
  onChange,
  onRefused,
}: {
  context: SlicerContext;
  profiles: NozzleProfiles | undefined;
  choices: SliceChoices;
  onChange: (change: (current: SliceChoices) => SliceChoices) => void;
  /** Why the nozzle was not changed. */
  onRefused: (reason: string) => void;
}): { actions: ChoiceActions; letGo: string[] } {
  const { language } = usePrinterTranslations();
  const client = useQueryClient();
  const [isChangingNozzle, setChanging] = useState(false);
  /** Names of the profiles that did not go with the nozzle `on`. */
  const [letGo, setLetGo] = useState<{ on: string; names: string[] }>({ on: '', names: [] });
  const edit = useStable((change: (current: SliceChoices) => SliceChoices) =>
    onChange((now) => pinned(change(now), context)),
  );

  const nozzle = useStable(async (key: string) => {
    setChanging(true);
    try {
      const next = await client.fetchQuery(profilesQuery(context.printerId, key));
      let dropped = NOTHING_DROPPED;
      edit((current) => {
        const changed = withNozzle(current, key, next);
        dropped = changed.dropped;
        if (context.advanced) return changed.choices;
        // Who may not choose a printing profile leaves the one that is stored alone; it does not count for them.
        dropped = { ...dropped, process: null };
        return { ...changed.choices, process: current.process, profileStrength: current.profileStrength };
      });
      const nameOf = (list: { key: string; name: string }[] | undefined, gone: string) =>
        list?.find((item) => item.key === gone)?.name ?? gone;
      const names = dropped.filaments.map((gone) => nameOf(profiles?.filaments, gone));
      if (dropped.process !== null) names.unshift(nameOf(profiles?.processes, dropped.process));
      setLetGo({ on: key, names });
    } catch (failure) {
      onRefused(errorText(failure, language));
    } finally {
      setChanging(false);
    }
  });

  const { advanced: isAdvanced } = context;
  // The same while nothing about them changes: the settings are not drawn again for every move of a part.
  const actions = useMemo(
    (): ChoiceActions => ({
      isChangingNozzle,
      nozzle: (key) => void nozzle(key),
      plate: (plate) => edit((current) => ({ ...current, plate })),
      // As above for the stored printing profile.
      quality: (quality) => edit((current) => ({ ...(isAdvanced ? withProcess(current, null) : current), quality })),
      strength: (strength) =>
        edit((current) => ({
          ...current,
          strength,
          profileStrength: isAdvanced ? false : current.profileStrength,
        })),
      supports: (supports) => edit((current) => ({ ...current, supports })),
      filament: (place, key) => edit((current) => ({ ...current, filaments: { ...current.filaments, [place]: key } })),
      process: (key) => edit((current) => withProcess(current, key)),
      option: (key, value) =>
        edit((current) => {
          const advanced = { ...current.advanced };
          if (value === undefined) delete advanced[key];
          else advanced[key] = value;
          return { ...current, advanced };
        }),
      resetOptions: () => edit((current) => ({ ...current, advanced: {} })),
    }),
    [isChangingNozzle, isAdvanced, nozzle, edit],
  );
  // Told until another nozzle is chosen, or the step is taken back.
  return { letGo: letGo.on === choices.nozzle ? letGo.names : [], actions };
}
