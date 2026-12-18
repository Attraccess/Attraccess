import { nextPluginUpdateWindow, type PluginUpdateSchedule } from '@attraccess/shared';
import { usePluginsTranslations } from '../usePluginsTranslations';

interface Props {
  /** A complete schedule: at least a weekday, a start and a duration. */
  schedule: PluginUpdateSchedule;
  /** The time zone of the server, in which the window runs. */
  timeZone: string;
}

/** The window's start and end in the server zone; null when there is none or the browser does not know the zone. */
function formatWindow(schedule: PluginUpdateSchedule, now: Date, timeZone: string, language: string) {
  try {
    const updateWindow = nextPluginUpdateWindow(schedule, now, timeZone);
    if (!updateWindow) return null;
    const time = { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
    const day = { timeZone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' } as const;
    const dateTime = new Intl.DateTimeFormat(language, { ...day, ...time });
    const dayFormat = new Intl.DateTimeFormat(language, day);
    // The zone follows in brackets, so the times do not name it again.
    const end =
      dayFormat.format(updateWindow.start) === dayFormat.format(updateWindow.end)
        ? new Intl.DateTimeFormat(language, time).format(updateWindow.end)
        : dateTime.format(updateWindow.end);
    return { isOpen: updateWindow.start <= now, start: dateTime.format(updateWindow.start), end };
  } catch {
    // A zone of the server that this browser's time zone data lacks (RangeError): the hint above still names it.
    return null;
  }
}

/** The open or next window, written in the time zone of the server, and what happens in it. */
export function NextUpdateWindow({ schedule, timeZone }: Props) {
  const { t, language } = usePluginsTranslations();
  const updateWindow = formatWindow(schedule, new Date(), timeZone, language);
  if (!updateWindow) return null;
  return (
    <div className="flex flex-col gap-1 text-sm" data-cy="plugins-auto-updates-next-window">
      <p className="font-medium">
        {t(updateWindow.isOpen ? 'autoUpdates.openWindow' : 'autoUpdates.nextWindow', {
          start: updateWindow.start,
          end: updateWindow.end,
          timeZone,
        })}
      </p>
      <p className="text-muted">{t('autoUpdates.restartNote')}</p>
    </div>
  );
}
