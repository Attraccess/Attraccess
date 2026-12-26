import { useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';

/** The time of day, with the date when that is not today, as the person set it in the account. */
export function useClock(): (date: Date) => string {
  const time = useDateTimeFormatter({ showDate: false });
  const dateAndTime = useDateTimeFormatter();
  return (date) => String(date.toDateString() === new Date().toDateString() ? time(date) : dateAndTime(date));
}
