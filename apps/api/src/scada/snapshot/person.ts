import { createHmac } from 'node:crypto';
import { ScadaPersonalData, type ScadaFeedRecord } from '@attraccess/application-models';
import { formatUserDisplayName } from '@attraccess/shared';
import type { ScadaUserName } from './scada-snapshot-store.port';

/** Stable per feed: the same user is the same pseudonym until the feed's secret is regenerated. */
export const pseudonym = (secret: string, userId: number): string => pseudonymOf(secret, String(userId));

const pseudonymOf = (secret: string, value: string): string =>
  createHmac('sha256', secret).update(value).digest('hex').slice(0, 16);

/**
 * Names what the values plugins write for a feed depend on: its setting and its pseudonyms. A user id is a number, so
 * this never equals anybody's pseudonym.
 */
export const feedVersion = (
  secret: string,
  { personalData, personalDataRevision }: Pick<ScadaFeedRecord, 'personalData' | 'personalDataRevision'>,
): string => pseudonymOf(secret, `feed-version:${personalData}:${personalDataRevision}`);

/** How a user appears in the feed. Empty without a user, and always empty while personal data is off. */
export function publishedPerson(
  personalData: ScadaPersonalData,
  secret: string,
  users: Map<number, ScadaUserName>,
): (userId: number | null) => string {
  return (userId) => {
    if (userId === null || personalData === ScadaPersonalData.OFF) return '';
    if (personalData === ScadaPersonalData.PSEUDONYM) return pseudonym(secret, userId);
    const user = users.get(userId);
    return user ? formatUserDisplayName(user) : '';
  };
}
