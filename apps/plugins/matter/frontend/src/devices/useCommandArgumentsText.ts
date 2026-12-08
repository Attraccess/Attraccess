import { useNumberFormatter } from '@attraccess/plugins-frontend-ui';
import { useCallback } from 'react';
import {
  argumentToDisplay,
  editableArguments,
  type CommandArgs,
  type CommandDefinition,
} from '../../../shared/profiles';
import { useMatterTranslations } from '../i18n';
import { UNIT_SYMBOL } from './unitSymbol';

const NUMBER: Intl.NumberFormatOptions = { maximumFractionDigits: 3 };
const PERCENT: Intl.NumberFormatOptions = { style: 'unit', unit: 'percent', maximumFractionDigits: 3 };

/**
 * The arguments a command was sent with, as a person entered them: each labelled, converted back from the wire (kelvin,
 * not mireds; percent, not 100ths of a percent) with its unit, and an enum by its label. An argument the manifest does
 * not know, or whose wire value cannot be shown (a picked colour's hue and saturation or x and y), is left out: the
 * command's label says what was sent.
 */
export function useCommandArgumentsText() {
  const { t } = useMatterTranslations();
  const formatNumber = useNumberFormatter(NUMBER);
  const formatPercent = useNumberFormatter(PERCENT);
  return useCallback(
    (command: CommandDefinition | undefined, args: CommandArgs): string[] => {
      if (!command) return [];
      const texts: string[] = [];
      for (const argument of editableArguments(command)) {
        const wire = args[argument.name];
        const label = t(argument.labelKey);
        if (typeof wire === 'boolean') {
          texts.push(`${label}: ${t(wire ? 'devices.state.yes' : 'devices.state.no')}`);
          continue;
        }
        if (typeof wire !== 'number') continue;
        const option = argument.options?.find((entry) => entry.value === wire);
        if (option) {
          texts.push(`${label}: ${t(option.labelKey)}`);
          continue;
        }
        if (argument.options) continue;
        const shown = argumentToDisplay(argument.converter, wire);
        if (shown === null) continue;
        const unit = argument.unit && argument.unit !== '%' ? ` ${UNIT_SYMBOL[argument.unit]}` : '';
        texts.push(`${label}: ${argument.unit === '%' ? formatPercent(shown) : `${formatNumber(shown)}${unit}`}`);
      }
      return texts;
    },
    [t, formatNumber, formatPercent],
  );
}
