import { useState } from 'react';
import type { NodeDetailView } from '../devices/api';
import { DiagnosticsSection } from '../devices/DiagnosticsSection';
import { EndpointTree } from '../devices/EndpointTree';
import { nodeName } from '../devices/nodeLabel';
import { TestControlsLock } from '../devices/TestControlsLock';
import { useEndpointStates } from '../devices/useEndpointStates';
import { TermExplanation } from '../glossary/TermExplanation';
import { useMatterTranslations } from '../i18n';
import { useMatterPermissions } from '../permissions';

/**
 * A readable device's parts with their names, values and, behind an unlock, test controls for their commands
 * (`matter.devices.command-direct`), and the collapsed Diagnostics section. Renaming a part needs
 * `matter.devices.manage`. The unlock is not stored: it is gone when the device cannot be read, and when the tab is left.
 */
export function EndpointsContent({
  node,
  nodeId,
  onRenamed,
}: Readonly<{ node: NodeDetailView; nodeId: string; onRenamed: () => Promise<unknown> }>) {
  const { t } = useMatterTranslations();
  const { canRead, canManage, canCommandDirect } = useMatterPermissions();
  const [unlocked, setUnlocked] = useState(false);
  const endpointStates = useEndpointStates();
  const name = nodeName(node, (id) => t('devices.nodeFallback', { nodeId: id }));
  const testControls = canCommandDirect ? { unlocked } : null;
  const hasCommands = node.endpoints.some((part) => part.profiles.some((profile) => profile.commands.length > 0));
  return (
    <>
      <section className="mt:flex mt:flex-col mt:gap-3" data-cy="matter-endpoints">
        <h3 className="mt:text-lg mt:font-semibold">{t('devices.endpoint.title')}</h3>
        <TermExplanation term="endpoint" className="mt:text-muted" />
        {testControls && hasCommands && <TestControlsLock unlocked={unlocked} onChange={setUnlocked} />}
        <EndpointTree
          endpoints={node.endpoints}
          nodeId={nodeId}
          bridgeName={name}
          canEdit={canManage}
          canRead={canRead}
          testControls={testControls}
          onRenamed={onRenamed}
          onStateLoaded={endpointStates.report}
        />
      </section>
      <DiagnosticsSection node={node} endpointStates={endpointStates.states} />
    </>
  );
}
