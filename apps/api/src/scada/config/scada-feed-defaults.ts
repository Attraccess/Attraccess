import { hostname } from 'node:os';
import {
  SCADA_CATEGORIES,
  ScadaPersonalData,
  type ScadaCategories,
  type ScadaFeedSettings,
} from '@attraccess/application-models';

export const DEFAULT_GROUP_ID = 'Attraccess';

export const allCategories = (): ScadaCategories =>
  Object.fromEntries(SCADA_CATEGORIES.map((category) => [category, true])) as ScadaCategories;

/** The instance URL's host, or this machine's name, reduced to characters every SCADA accepts. */
export function defaultEdgeNodeId(instanceUrl: string | null, host: string = hostname()): string {
  let name = host;
  if (instanceUrl) {
    try {
      name = new URL(instanceUrl).host || host;
    } catch {
      // An unusable URL falls back to the host name.
    }
  }
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .slice(0, 64)
    .replace(/^-+|-+$/g, '');
  return slug || 'attraccess';
}

export const defaultFeedSettings = (edgeNodeId: string): ScadaFeedSettings => ({
  enabled: false,
  groupId: DEFAULT_GROUP_ID,
  edgeNodeId,
  primaryHostId: null,
  categories: allCategories(),
  pluginCategories: {},
  personalData: ScadaPersonalData.OFF,
  publishValuesAfterBirth: true,
});
