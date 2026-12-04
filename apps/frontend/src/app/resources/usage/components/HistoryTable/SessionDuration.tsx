// How long a machine session ran, or that it is still running, and whether it has notes
// FEATURE: the usage history sorts by its time and duration columns across all pages
import { Chip } from '@heroui/react';
import { ResourceUsage } from '@attraccess/react-query-client';
import { DurationDisplay, TFunction } from '@attraccess/plugins-frontend-ui';
import { MessageSquareText } from 'lucide-react';

export function SessionDuration({ session, t }: Readonly<{ session: ResourceUsage; t: TFunction }>) {
  const hasNotes = ((session.startNotes || '') + (session.endNotes || '')).trim().length > 0;
  return (
    <div className="flex items-center gap-2">
      <DurationDisplay
        minutes={session.usageInMinutes >= 0 ? session.usageInMinutes : null}
        alternativeText={
          <Chip color="accent" variant="soft">
            {t('rows.machine.inProgress')}
          </Chip>
        }
      />
      {hasNotes && <MessageSquareText className="w-4 h-4" role="img" aria-label={t('rows.machine.hasNotes')} />}
    </div>
  );
}
