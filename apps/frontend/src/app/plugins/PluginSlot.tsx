import {
  PluginLiveUpdatesIdentityProvider,
  PluginSlotContext,
  PluginSlotContribution,
} from '@attraccess/plugins-frontend-sdk';
import { PlugIcon } from 'lucide-react';
import { FlatSection } from '../../components/flatSection';
import { PluginSlotBoundary } from './PluginSlotBoundary';
import { usePluginSlotContributions } from './usePluginSlotContributions';

// Runs a contribution's render() inside the boundary's subtree so a throw during
// render is caught by the surrounding PluginSlotBoundary.
function SlotContribution({
  contribution,
  context,
}: {
  contribution: PluginSlotContribution;
  context: PluginSlotContext;
}) {
  return <>{contribution.render(context)}</>;
}

export interface PluginSlotProps<Context extends PluginSlotContext = PluginSlotContext> {
  // Host extension-point id. Plugins target this via getSlotContributions().
  slotId: string;
  // Context handed to each contribution (e.g. the selected entity id). The host
  // types this per slot (e.g. `{ mqttServerId: number }`); it stays a plain
  // object so the SDK keeps no domain knowledge.
  context?: Context;
  // When set, each contribution renders inside a titled section (the contribution's
  // own `title` wins). The section sits inside the error boundary, so a crashing
  // contribution leaves no empty section behind.
  sectionTitle?: string;
}

// Generic extension point: renders every plugin contribution registered for
// `slotId`, each wrapped in an error boundary. Renders nothing (no wrapper DOM)
// when no plugin contributes, so the host UI is unchanged without plugins.
// `Context` lets the host type the context it passes per slot at the call site.
export function PluginSlot<Context extends PluginSlotContext = PluginSlotContext>({
  slotId,
  context,
  sectionTitle,
}: PluginSlotProps<Context>) {
  const contributions = usePluginSlotContributions(slotId);

  if (contributions.length === 0) {
    return null;
  }

  const slotContext: Context = context ?? ({} as Context);

  return (
    <>
      {contributions.map(({ contribution, pluginName, manifestName }, index) => (
        <PluginSlotBoundary
          key={contribution.key ?? `${pluginName}-${index}`}
          pluginName={pluginName}
          slotId={slotId}
          contributionKey={contribution.key}
        >
          <PluginLiveUpdatesIdentityProvider name={manifestName}>
            {sectionTitle ? (
              <FlatSection icon={<PlugIcon className="size-4" />} title={contribution.title ?? sectionTitle}>
                <SlotContribution contribution={contribution} context={slotContext} />
              </FlatSection>
            ) : (
              <SlotContribution contribution={contribution} context={slotContext} />
            )}
          </PluginLiveUpdatesIdentityProvider>
        </PluginSlotBoundary>
      ))}
    </>
  );
}
