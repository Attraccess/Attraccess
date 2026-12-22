import { ModalBody, ModalFooter, ModalHeader, Tabs } from '@heroui/react';
import { TabsListContainer, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ReactNode } from 'react';
import { DataZoneContext } from './dataZoneContext';
import { NodeEditorHeading } from './NodeEditorHeading';
import { NodeSettingsCard } from './NodeSettingsCard';
import de from './de.json';
import en from './en.json';

interface Props {
  title: string;
  description: string;
  isTrigger: boolean;
  input: ReactNode;
  output: ReactNode;
  footer: ReactNode;
  /** Where the settings form goes (see useMovableContent). */
  settingsHost: (element: HTMLElement | null) => void;
  tab: string | number;
  onTabChange: (tab: string | number) => void;
}

/** The node dialog below 1024px: a header, tabs (Settings first, in the raised settings card) and a footer. */
export function NodeEditorNarrowLayout(props: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const { title, description, isTrigger, footer, settingsHost, tab, onTabChange } = props;
  const columns = isTrigger ? (['settings', 'output'] as const) : (['input', 'settings', 'output'] as const);
  return (
    <>
      <ModalHeader className="flex flex-col gap-1">
        <NodeEditorHeading title={title} description={description} isTrigger={isTrigger} />
      </ModalHeader>
      <ModalBody>
        <DataZoneContext.Provider value="tab">
          <Tabs selectedKey={tab} onSelectionChange={onTabChange} data-cy="node-editor-tabs">
            <TabsListContainer>
              <Tabs.List aria-label={t('nodeEditorView.columns.label')}>
                {columns.map((column) => (
                  <Tabs.Tab key={column} id={column}>
                    {t(`nodeEditorView.columns.${column}`)}
                    <Tabs.Indicator />
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </TabsListContainer>
            {columns.map((column) => (
              // The settings form stays mounted on the other tabs, as "Apply" checks it, but hidden: a force-mounted
              // panel that is not selected is only made inert.
              <Tabs.Panel key={column} id={column} shouldForceMount={column === 'settings'} className="pt-3">
                {column === 'settings' ? (
                  <div hidden={tab !== 'settings'}>
                    <NodeSettingsCard>
                      <div ref={settingsHost} />
                    </NodeSettingsCard>
                  </div>
                ) : (
                  props[column]
                )}
              </Tabs.Panel>
            ))}
          </Tabs>
        </DataZoneContext.Provider>
      </ModalBody>
      <ModalFooter className="flex flex-wrap justify-end gap-2">{footer}</ModalFooter>
    </>
  );
}
