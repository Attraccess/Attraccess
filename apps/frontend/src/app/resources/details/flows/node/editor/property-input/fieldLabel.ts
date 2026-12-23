import type { TExists, TFunction } from '@attraccess/plugins-frontend-ui';
import type { Property } from './ScalarPropertyInputs';

/**
 * The label of a setting: the schema's (localized) title, else the node's translation. A plugin's setting can have
 * neither: it shows `fallback`, by default the setting's own name, and never a raw translation key.
 */
export function fieldLabel(
  schema: Property<unknown>,
  nodeType: string,
  name: string,
  t: TFunction,
  tExists?: TExists,
  fallback = name.split('.').at(-1) ?? name,
): string {
  const key = `nodes.${nodeType}.config.${name}.label`;
  return schema.title || (tExists && !tExists(key) ? fallback : t(key));
}
