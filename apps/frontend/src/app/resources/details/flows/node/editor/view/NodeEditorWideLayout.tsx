import type { ReactNode } from 'react';
import { DataZoneContext } from './dataZoneContext';
import { NodeEditorHeading } from './NodeEditorHeading';
import { NodeSettingsCard } from './NodeSettingsCard';

interface Props {
  nodeType: string;
  title: string;
  description: string;
  isTrigger: boolean;
  input: ReactNode;
  output: ReactNode;
  footer: ReactNode;
  /** Where the settings form goes (see useMovableContent). */
  settingsHost: (element: HTMLElement | null) => void;
}

/**
 * The node dialog from 1024px: Input | Settings | Output, with the data zones on the dialog's recessed background and
 * the settings as a raised card that holds the step's title and the buttons; each column scrolls on its own.
 */
export function NodeEditorWideLayout(props: Readonly<Props>) {
  const { nodeType, title, description, isTrigger, input, output, footer, settingsHost } = props;
  return (
    <DataZoneContext.Provider value="column">
      <div
        className={`grid h-full min-h-0 py-6 ${isTrigger ? 'grid-cols-[1.3fr_1fr] pl-6' : 'grid-cols-[1fr_1.3fr_1fr]'}`}
        data-cy="node-editor-columns"
      >
        {isTrigger ? null : input}
        <NodeSettingsCard
          heading={
            <NodeEditorHeading nodeType={nodeType} title={title} description={description} isTrigger={isTrigger} />
          }
          footer={footer}
        >
          <div ref={settingsHost} />
        </NodeSettingsCard>
        {output}
      </div>
    </DataZoneContext.Provider>
  );
}
