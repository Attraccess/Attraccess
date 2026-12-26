import type { DevicePartDto, UsedByFlowsDto } from '@attraccess/react-query-client';
import { Select } from '../../../components/select';
import { chosenOption, matchOptions, NO_MATCH, usedId } from './matchOptions';
import { useReplaceTranslations } from './useReplaceTranslations';

interface MatchRowsProps {
  used: readonly UsedByFlowsDto[];
  /** The parts of the Zigbee device. */
  parts: readonly DevicePartDto[];
  chosen: Readonly<Record<string, string>>;
  onChoose: (row: string, option: string) => void;
}

/** One row for each thing of the MQTT device that a flow uses, to say what it is on the Zigbee device. */
export function MatchRows({ used, parts, chosen, onChoose }: Readonly<MatchRowsProps>) {
  const { t, language } = useReplaceTranslations();
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium">{t('match.title')}</h2>
      <p className="text-sm text-muted">{t('match.hint')}</p>
      <ul className="divide-y divide-separator">
        {used.map((entry) => {
          const options = matchOptions(entry.kind, parts, language);
          const value = chosen[usedId(entry)] ?? chosenOption(entry, options, chosen)?.id;
          const name = entry.name[language];
          return (
            <li key={usedId(entry)} className="grid items-center gap-2 py-2 sm:grid-cols-2">
              <span className="wrap-anywhere">
                {name}{' '}
                <span className="text-sm text-muted">
                  {t(`match.${entry.kind}`)}
                  {entry.kind === 'states' ? ` · ${entry.unit ?? t('match.noUnit')}` : ''}
                </span>
              </span>
              <Select
                variant="secondary"
                aria-label={t('match.target', { name })}
                placeholder={t('match.choose')}
                // An empty value and not none: the field stays controlled.
                value={value ?? ''}
                items={[
                  ...options.map(({ id, label }) => ({ key: id, label })),
                  { key: NO_MATCH, label: t('match.none') },
                ]}
                onChange={(option) => onChoose(usedId(entry), option)}
                className="w-full min-w-0"
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
