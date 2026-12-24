/** What a server that does not send the time gets: the value of the app before the server knew one. */
export const DEFAULT_AUTO_LOGOFF_SECONDS = 30;

export function autoLogoffFrom(seconds: number | undefined): number {
  return Number.isInteger(seconds) && seconds > 0 ? seconds : DEFAULT_AUTO_LOGOFF_SECONDS;
}
