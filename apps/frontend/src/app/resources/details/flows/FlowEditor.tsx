import { useMemo } from 'react';
import type { FlowOwner } from './flowOwner';
import { flowOwnerKey } from './flowOwner';
import { FlowProvider } from './context/index';
import { FlowEditorContent } from './FlowEditorContent';
import type { StoppedFlowDto } from '@attraccess/react-query-client';
import type { EditorBridge } from './simpleMode/editorBridge';

/** The flow editor for any owner: a resource's own flow or a global flow. A stopped flow is repaired here first. */
export function FlowEditor({
  owner,
  stopped,
  bridge,
}: Readonly<{ owner: FlowOwner; stopped: StoppedFlowDto | null; bridge?: EditorBridge }>) {
  const ownerIdentity = flowOwnerKey(owner);
  // Memoised on the identity: children key their queries and effects on the owner object.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the identity string covers every field of the owner.
  const stableOwner = useMemo(() => owner, [ownerIdentity]);

  return (
    <FlowProvider key={ownerIdentity} owner={stableOwner}>
      <FlowEditorContent stopped={stopped} bridge={bridge} />
    </FlowProvider>
  );
}
