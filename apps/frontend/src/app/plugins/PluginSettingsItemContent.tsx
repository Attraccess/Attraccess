import { PluginLiveUpdatesIdentityProvider, type ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
import type { ReactNode } from 'react';
import { PluginSlotBoundary } from './PluginSlotBoundary';

interface Props {
  slotId: string;
  pluginName: string;
  manifestName: string;
  contributionKey?: string;
  context: ResourceSlotContext;
  render(context: ResourceSlotContext): ReactNode;
}

/** The body of one plugin entry in a settings directory, isolated so a throwing plugin cannot take the page down. */
export function PluginSettingsItemContent({
  slotId,
  pluginName,
  manifestName,
  contributionKey,
  context,
  render,
}: Readonly<Props>) {
  return (
    <PluginSlotBoundary pluginName={pluginName} slotId={slotId} contributionKey={contributionKey}>
      <PluginLiveUpdatesIdentityProvider name={manifestName}>
        <Rendered context={context} render={render} />
      </PluginLiveUpdatesIdentityProvider>
    </PluginSlotBoundary>
  );
}

// Calls render() inside the boundary's subtree, so a throw during render is caught by it.
function Rendered({ context, render }: Readonly<Pick<Props, 'context' | 'render'>>) {
  return <>{render(context)}</>;
}
