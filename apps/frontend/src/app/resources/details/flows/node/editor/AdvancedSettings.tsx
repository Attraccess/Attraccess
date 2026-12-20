import { Button, Disclosure } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ReactNode } from 'react';
import { InputOverridesList } from './InputOverridesList';
import de from './de.json';
import en from './en.json';

interface Props {
  /** Open from the start, e.g. because one of the settings in it was changed. */
  defaultExpanded: boolean;
  /** The advanced settings. */
  children?: ReactNode;
  overrides: ReadonlyArray<{ label: string; path: string }>;
}

/** "Advanced": the rarely needed settings of a node and the values the incoming data can replace them with. */
export function AdvancedSettings({ defaultExpanded, children, overrides }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  return (
    <Disclosure defaultExpanded={defaultExpanded}>
      <Disclosure.Heading>
        <Button slot="trigger" size="sm" variant="ghost">
          {t('advancedSettings.title')}
          <Disclosure.Indicator />
        </Button>
      </Disclosure.Heading>
      <Disclosure.Content>
        <div className="flex flex-col gap-4 pt-2">
          {children}
          {overrides.length > 0 ? <InputOverridesList overrides={overrides} /> : null}
        </div>
      </Disclosure.Content>
    </Disclosure>
  );
}
