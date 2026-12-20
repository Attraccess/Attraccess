import type { TFunction } from '@attraccess/plugins-frontend-ui';
import type { Property } from './ScalarPropertyInputs';

/** The label of a setting: the schema's (localized) title, else the node's translation. */
export function fieldLabel(schema: Property<unknown>, nodeType: string, name: string, t: TFunction): string {
  return schema.title ?? t('nodes.' + nodeType + '.config.' + name + '.label');
}
