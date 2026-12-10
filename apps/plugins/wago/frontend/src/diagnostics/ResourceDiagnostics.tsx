import { useSyncExternalStore } from 'react';
import { WagoDiagnosticsBoundary } from './ControllerDiagnostics';
import { ConnectionRows } from './ConnectionRows';
import { withUnknownConnections } from './describeResourceSection';
import { usesWago } from './resourceDiagnosticsModel';
import { SetupProblems } from './SetupProblems';
import { useResourceDiagnosticsQuery } from './useResourceDiagnosticsQuery';

export interface ResourceDiagnosticsAccess {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => boolean;
}

export function ResourceDiagnostics(props: { resourceId: number; access: ResourceDiagnosticsAccess }) {
  const allowed = useSyncExternalStore(props.access.subscribe, props.access.getSnapshot);
  // Unmount even cached diagnostics on permission loss. The endpoint independently enforces this permission.
  if (!allowed) return null;
  return (
    <WagoDiagnosticsBoundary key={props.resourceId}>
      <ResourceDiagnosticsContent {...props} />
    </WagoDiagnosticsBoundary>
  );
}

/** Body of the resource section: the controllers' connection state and the setup problems, if any. */
function ResourceDiagnosticsContent({ resourceId }: { resourceId: number }) {
  const query = useResourceDiagnosticsQuery(resourceId);
  // ponytail: a failed diagnostics lookup is not worth cluttering the resource page; the WAGO page shows details.
  if (!query.data || !usesWago(query.data)) return null;
  const data = query.isError ? withUnknownConnections(query.data) : query.data;
  return (
    <div className="wg:flex wg:flex-col wg:gap-3">
      {data.controllers.length > 0 && <ConnectionRows controllers={data.controllers} />}
      <SetupProblems resourceId={resourceId} data={data} />
    </div>
  );
}
