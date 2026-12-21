import { ModalBody, ModalFooter, ModalHeader, Tabs } from '@heroui/react';
import { TabsListContainer, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useState, type ReactNode } from 'react';
import { useMinWidth } from '../../../../../../../hooks/useIsDesktop';
import { DataZoneContext } from './dataZoneContext';
import { NodeEditorHeading } from './NodeEditorHeading';
import { NodeSettingsCard } from './NodeSettingsCard';
import de from './de.json';
import en from './en.json';

export interface NodeEditorContentProps {
  nodeType: string;
  title: string;
  description: string;
  /** A trigger starts the flow and receives nothing: no Input zone. */
  isTrigger: boolean;
  input: ReactNode;
  settings: ReactNode;
  output: ReactNode;
  /** Cancel / Apply, or Close in view mode. */
  footer: ReactNode;
}

/**
 * What the node dialog shows, mounted only while it is open: so it watches the width only then, and opens on the
 * Settings tab each time. From 1024px: Input | Settings | Output, with the data zones on the dialog's recessed
 * background and the settings as a raised card that holds the step's title and the buttons; each column scrolls on its
 * own. Below 1024px: a header, tabs (Settings first, in the same raised card) and a footer.
 */
export function NodeEditorContent(props: Readonly<NodeEditorContentProps>) {
  const { t } = useTranslations({ en, de });
  const isWide = useMinWidth(1024);
  const [tab, setTab] = useState<string | number>('settings');
  const { nodeType, title, description, isTrigger, footer } = props;

  if (isWide) {
    return (
      <DataZoneContext.Provider value="column">
        <div
          className={`grid h-full min-h-0 py-6 ${isTrigger ? 'grid-cols-[1.3fr_1fr] pl-6' : 'grid-cols-[1fr_1.3fr_1fr]'}`}
          data-cy="node-editor-columns"
        >
          {isTrigger ? null : props.input}
          <NodeSettingsCard
            heading={
              <NodeEditorHeading nodeType={nodeType} title={title} description={description} isTrigger={isTrigger} />
            }
            footer={footer}
          >
            {props.settings}
          </NodeSettingsCard>
          {props.output}
        </div>
      </DataZoneContext.Provider>
    );
  }

  const columns = isTrigger ? (['settings', 'output'] as const) : (['input', 'settings', 'output'] as const);
  return (
    <>
      <ModalHeader className="flex flex-col gap-1">
        <NodeEditorHeading title={title} description={description} isTrigger={isTrigger} />
      </ModalHeader>
      <ModalBody>
        <DataZoneContext.Provider value="tab">
          <Tabs selectedKey={tab} onSelectionChange={setTab} data-cy="node-editor-tabs">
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
                    <NodeSettingsCard>{props.settings}</NodeSettingsCard>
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
