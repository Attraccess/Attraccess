import { nextPluginUpdateWindow, type PluginUpdateSchedule } from '@attraccess/shared';
import { usePluginsTranslations } from '../usePluginsTranslations';

interface Props {
  /** A complete schedule: at least a weekday, a start and a duration. */
  schedule: PluginUpdateSchedule;
  /** The time zone of the server, in which the window runs. */
  timeZone: string;
}

/** The open or next window, written in the time zone of the server, and what happens in it. */
export function NextUpdateWindow({ schedule, timeZone }: Props) {
  const { t, language } = usePluginsTranslations();
  const now = new Date();
  const updateWindow = nextPluginUpdateWindow(schedule, now, timeZone);
  if (!updateWindow) return null;
  const time = { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
  const day = { timeZone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' } as const;
  const dateTime = new Intl.DateTimeFormat(language, { ...day, ...time });
  const sameDay = (left: Date, right: Date) =>
    new Intl.DateTimeFormat(language, day).format(left) === new Intl.DateTimeFormat(language, day).format(right);
  // The zone follows in brackets, so the times do not name it again.
  const end = sameDay(updateWindow.start, updateWindow.end)
    ? new Intl.DateTimeFormat(language, time).format(updateWindow.end)
    : dateTime.format(updateWindow.end);
  return (
    <div className="flex flex-col gap-1 text-sm" data-cy="plugins-auto-updates-next-window">
      <p className="font-medium">
        {t(updateWindow.start <= now ? 'autoUpdates.openWindow' : 'autoUpdates.nextWindow', {
          start: dateTime.format(updateWindow.start),
          end,
          timeZone,
        })}
      </p>
      <p className="text-muted">{t('autoUpdates.restartNote')}</p>
    </div>
  );
}
