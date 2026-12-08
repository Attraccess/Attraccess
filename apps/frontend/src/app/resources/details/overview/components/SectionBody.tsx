import { RESOURCE_OVERVIEW_SLOT } from '@attraccess/plugins-frontend-sdk';
import { PluginSlotBoundary } from '../../../../plugins/PluginSlotBoundary';
import { useOverviewSections } from '../model/useOverviewSections';
import type { OverviewSection } from '../model/types';
import { RenderSection } from './RenderSection';

/** A section's full content. A body that throws takes only its own section off the page. */
export function SectionBody({ section }: Readonly<{ section: OverviewSection }>) {
  const { resourceId, dropSection } = useOverviewSections();
  return (
    <PluginSlotBoundary
      slotId={RESOURCE_OVERVIEW_SLOT}
      pluginName={section.plugin?.pluginName ?? 'core'}
      contributionKey={section.plugin?.contributionKey ?? section.key}
      onError={() => dropSection(section.key)}
    >
      <RenderSection section={section} resourceId={resourceId} />
    </PluginSlotBoundary>
  );
}
