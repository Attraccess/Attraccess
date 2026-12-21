import { Card, ModalBody, ModalFooter, ModalHeader, ModalHeading, Tabs } from '@heroui/react';
import { StandardModal, TabsListContainer, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useState, type ReactNode } from 'react';
import { useMinWidth } from '../../../../../../../hooks/useIsDesktop';
import { DataZoneContext } from './dataZoneContext';
import { NodeSettingsCard } from './NodeSettingsCard';
import de from './de.json';
import en from './en.json';

interface Props {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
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

/** The dialog's own background is the recessed level the Input and Output zones sit on. */
const RECESSED = 'bg-surface-secondary dark:bg-background';

/**
 * The node dialog. From 1024px: Input | Settings | Output, with the data zones on a recessed background and the
 * settings as a raised card that holds the step's title and the buttons; each column scrolls on its own. Below
 * 1024px: a header, tabs (Settings first, in the same raised card) and a footer.
 */
export function NodeEditorLayout(props: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const isWide = useMinWidth(1024);
  const [tab, setTab] = useState<string | number>('settings');
  const { isOpen, onOpenChange, title, description, isTrigger, footer } = props;
  const note = isTrigger ? <p className="text-sm text-muted">{t('nodeEditorView.input.trigger')}</p> : null;

  if (isWide) {
    return (
      <StandardModal
        size="full"
        isOpen={isOpen}
        onOpenChange={onOpenChange}
        dialogProps={{ 'aria-label': title, className: `lg:max-w-7xl ${RECESSED} p-0` }}
      >
        <DataZoneContext.Provider value="column">
          <div
            className={`grid h-full min-h-0 py-6 ${isTrigger ? 'grid-cols-[1.3fr_1fr] pl-6' : 'grid-cols-[1fr_1.3fr_1fr]'}`}
            data-cy="node-editor-columns"
          >
            {isTrigger ? null : props.input}
            <NodeSettingsCard
              nodeType={props.nodeType}
              title={title}
              description={description}
              note={note}
              footer={footer}
            >
              {props.settings}
            </NodeSettingsCard>
            {props.output}
          </div>
        </DataZoneContext.Provider>
      </StandardModal>
    );
  }

  const columns = isTrigger ? (['settings', 'output'] as const) : (['input', 'settings', 'output'] as const);
  return (
    <StandardModal
      size="full"
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      dialogProps={{ 'aria-label': title, className: RECESSED }}
    >
      <ModalHeader className="flex flex-col gap-1">
        <ModalHeading className="text-lg font-semibold">{title}</ModalHeading>
        {description ? <p className="text-sm text-muted">{description}</p> : null}
        {note}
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
                    <Card variant="default" className="bg-overlay shadow-overlay" data-cy="node-editor-settings">
                      <Card.Content>{props.settings}</Card.Content>
                    </Card>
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
    </StandardModal>
  );
}
