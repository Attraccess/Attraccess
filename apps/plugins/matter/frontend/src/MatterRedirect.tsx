import { Navigate, useParams } from 'react-router-dom';

/** An old address of the plugin: the page it was is now a page of the host (see `MATTER_REDIRECTS`). */
export function MatterRedirect({ to }: Readonly<{ to: (nodeId: string | undefined, tab?: string) => string }>) {
  const { nodeId, tab } = useParams<{ nodeId: string; tab: string }>();
  // An address that is no Matter node ID (a decimal number) leads to the list.
  return <Navigate replace to={to(nodeId && /^\d{1,20}$/.test(nodeId) ? nodeId : undefined, tab)} />;
}
