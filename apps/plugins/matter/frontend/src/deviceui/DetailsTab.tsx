import { AdministratorsSection } from '../devices/AdministratorsSection';
import { HealthSection } from '../devices/HealthSection';
import { IdentityCard } from '../devices/IdentityCard';
import { NodeDetailGate } from './NodeDetailGate';

/** The device's health in detail, its identity (maker, product, software) and the controllers that administer it. */
export function DetailsTab({ nodeId }: Readonly<{ nodeId: string }>) {
  return (
    <NodeDetailGate nodeId={nodeId}>
      {(node) => (
        <>
          <HealthSection health={node.health} />
          <IdentityCard node={node} />
          <AdministratorsSection administrators={node.administrators} />
        </>
      )}
    </NodeDetailGate>
  );
}
