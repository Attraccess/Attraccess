import { useState, type ReactNode } from 'react';
import { useMinWidth } from '../../../../../../../hooks/useIsDesktop';
import { NodeEditorNarrowLayout } from './NodeEditorNarrowLayout';
import { NodeEditorWideLayout } from './NodeEditorWideLayout';
import { useMovableContent } from './useMovableContent';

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
 * Settings tab each time. From 1024px the wide layout, below it the tabs. The settings form keeps its state when the
 * width crosses 1024px while the dialog is open (a tablet turned): it is mounted once, here, and only its DOM moves
 * into the layout shown.
 */
export function NodeEditorContent({ settings, ...props }: Readonly<NodeEditorContentProps>) {
  const isWide = useMinWidth(1024);
  const [tab, setTab] = useState<string | number>('settings');
  const movable = useMovableContent(settings);

  return (
    <>
      {isWide ? (
        <NodeEditorWideLayout {...props} settingsHost={movable.host} />
      ) : (
        <NodeEditorNarrowLayout {...props} settingsHost={movable.host} tab={tab} onTabChange={setTab} />
      )}
      {/* After the layout: its host takes the form's DOM before the form's own effects look for their elements in the
          document (react-aria drops a description id it cannot find there). */}
      {movable.portal}
    </>
  );
}
