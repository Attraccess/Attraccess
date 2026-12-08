import { cn } from '@heroui/react';
import { useOverviewSections } from '../model/useOverviewSections';
import { SectionBody } from './SectionBody';

/** Plugins that only provide a body: rendered as is, so a body that renders nothing leaves nothing behind. */
export function LegacySections({ className }: Readonly<{ className?: string }>) {
  const { sections } = useOverviewSections();
  const legacy = sections.filter((section) => section.isLegacy);
  if (!legacy.length) return null;
  return (
    // `empty:hidden`: no box around bodies that render nothing, such as a contribution that only opens dialogs.
    <div className={cn('flex flex-col gap-5 empty:hidden', className)} data-cy="resource-plugin-fallback">
      {legacy.map((section) => (
        <SectionBody key={section.key} section={section} />
      ))}
    </div>
  );
}
