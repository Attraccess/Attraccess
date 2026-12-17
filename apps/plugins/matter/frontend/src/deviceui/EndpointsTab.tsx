import { EndpointsContent } from './EndpointsContent';
import { NodeDetailGate } from './NodeDetailGate';

/** The device's parts and diagnostics, or why the device cannot be read. */
export function EndpointsTab({ nodeId }: Readonly<{ nodeId: string }>) {
  return (
    <NodeDetailGate nodeId={nodeId} dataCy="matter-device-detail">
      {(node, refetch) => <EndpointsContent node={node} nodeId={nodeId} onRenamed={refetch} />}
    </NodeDetailGate>
  );
}
