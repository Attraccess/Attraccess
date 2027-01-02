import { humanize } from '../audit-log-model';
import en from '../en.json';
import { TFunction } from '@attraccess/plugins-frontend-ui';

/** A provider setting that a snapshot names without its value, because the value was too long or not usable. */
const OMITTED_SETTING = /^configuration\.omitted\.(\w+)\.(byteLength|count)$/;

export function auditLabel(
  section: 'events' | 'targets' | 'fields' | 'settingNames',
  value: string,
  t: TFunction,
): string {
  const [, setting, measure] = (section === 'fields' && OMITTED_SETTING.exec(value)) || [];
  if (setting) {
    const field = auditLabel('fields', setting === 'name' ? setting : `configuration.${setting}`, t);
    return t(`omittedSetting.${measure}`, { field });
  }
  return Object.hasOwn(en[section], value) ? t(`${section}[${JSON.stringify(value)}]`) : humanize(value);
}
