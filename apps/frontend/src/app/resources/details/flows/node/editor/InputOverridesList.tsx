import { Description } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useId } from 'react';
import de from './de.json';
import en from './en.json';

interface Props {
  /** Each setting by its label, with the path of the value that replaces it. */
  overrides: ReadonlyArray<{ label: string; path: string }>;
}

/** "Values from incoming data": the settings that a value in the data reaching the node replaces. */
export function InputOverridesList({ overrides }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2 rounded-xl border border-default p-3">
      <h4 id={titleId} className="text-sm font-medium">
        {t('advancedSettings.overrides.title')}
      </h4>
      <ul className="flex flex-col gap-1 text-sm">
        {overrides.map(({ label, path }) => (
          <li key={`${label}-${path}`}>
            {label} ← <code className="font-mono">{path}</code>
          </li>
        ))}
      </ul>
      <Description className="block">{t('advancedSettings.overrides.hint')}</Description>
    </section>
  );
}
