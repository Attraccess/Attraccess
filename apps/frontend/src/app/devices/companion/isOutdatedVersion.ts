import { lt, valid } from 'semver';

/** Whether an installed app is older than the server's. Nothing is claimed when either version is missing or invalid. */
export function isOutdatedVersion(installed: string | null | undefined, latest: string | null | undefined): boolean {
  if (!installed || !latest || !valid(installed) || !valid(latest)) return false;
  return lt(installed, latest);
}
