import type { TFunction } from '@attraccess/plugins-frontend-ui';
import type { DeviceDraft } from './model/draft';

const LISTS = ['states', 'events', 'actions'] as const;
type List = (typeof LISTS)[number];

/** In which part of the form an issue is, for people who cannot see the field. */
export function issuePlace(path: string, draft: DeviceDraft, t: TFunction): string {
  const [section, index, ...field] = path.split('.');
  if (section === 'name') return t('device.name');
  if (section === 'connections')
    return index === undefined ? t('connections.title') : `${t('connections.title')} ${Number(index) + 1}`;
  if (!LISTS.includes(section as List)) return t('device.title');

  const item = index === undefined ? undefined : draft[section as List][Number(index)];
  if (!item) return t(`${section}.title`);
  const place = `${t(`${section}.title`)}, ${item.name || Number(index) + 1}`;
  // A missing name cannot name the place, and "name" says more than that something is not valid.
  return field.join('.') === 'name' ? `${place}, ${t('device.name')}` : place;
}
