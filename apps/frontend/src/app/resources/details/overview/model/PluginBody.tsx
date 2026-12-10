import type { ResourceOverviewContribution, ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';

/** Runs a contribution's render() inside the surrounding error boundary's subtree. */
export function PluginBody({
  section,
  context,
}: Readonly<{ section: ResourceOverviewContribution; context: ResourceSlotContext }>) {
  return <>{section.render(context)}</>;
}
