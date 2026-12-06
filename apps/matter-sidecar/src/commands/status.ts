import { Status } from '@matter/main/types';

/** The specification's name of a status code, such as `UNSUPPORTED_COMMAND`; `STATUS_<n>` for one it does not name. */
export function statusName(status: number): string {
  const name = (Status as unknown as Record<number, string | undefined>)[status];
  return name ? name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase() : `STATUS_${status}`;
}
