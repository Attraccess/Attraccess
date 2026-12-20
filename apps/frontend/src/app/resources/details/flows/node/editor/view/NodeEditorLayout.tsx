import { Tabs } from '@heroui/react';
import { TabsListContainer, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ReactNode } from 'react';
import { useMinWidth } from '../../../../../../../hooks/useIsDesktop';
import de from './de.json';
import en from './en.json';

interface Props {
  input: ReactNode;
  settings: ReactNode;
  output: ReactNode;
}

const COLUMNS = ['input', 'settings', 'output'] as const;

/** The node dialog body: Input | Settings | Output side by side from 1024px, as tabs (Settings first) below. */
export function NodeEditorLayout(props: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const isWide = useMinWidth(1024);

  if (isWide) {
    return (
      <div className="grid grid-cols-3 gap-6" data-cy="node-editor-columns">
        {COLUMNS.map((column) => (
          <section key={column} aria-labelledby={`node-editor-${column}`} className="flex min-w-0 flex-col gap-3">
            <h3 id={`node-editor-${column}`} className="font-semibold">
              {t(`nodeEditorView.columns.${column}`)}
            </h3>
            {props[column]}
          </section>
        ))}
      </div>
    );
  }

  return (
    <Tabs defaultSelectedKey="settings" data-cy="node-editor-tabs">
      <TabsListContainer>
        <Tabs.List aria-label={t('nodeEditorView.columns.label')}>
          {COLUMNS.map((column) => (
            <Tabs.Tab key={column} id={column}>
              {t(`nodeEditorView.columns.${column}`)}
              <Tabs.Indicator />
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </TabsListContainer>
      {COLUMNS.map((column) => (
        // The settings form stays mounted on the other tabs: "Apply" checks it.
        <Tabs.Panel key={column} id={column} shouldForceMount={column === 'settings'} className="pt-3">
          {props[column]}
        </Tabs.Panel>
      ))}
    </Tabs>
  );
}
