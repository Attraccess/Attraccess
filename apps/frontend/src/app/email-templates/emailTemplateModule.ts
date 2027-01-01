import { EmailTemplateType } from '@attraccess/application-models';

const TEMPLATE_MODULES: Partial<Record<string, string>> = {
  [EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY]: 'billing',
  [EmailTemplateType.MAINTENANCE_REQUEST_CREATED]: 'maintenance',
  [EmailTemplateType.SSO_ACCESS_REMOVED]: 'sso',
  // Reservations plugin: maintenance windows are empty without the module, so these are never sent.
  'plugin.reservations.maintenance-affected': 'maintenance',
  'plugin.reservations.maintenance-change-request': 'maintenance',
};

/** The license module without which a template is never sent. */
export function emailTemplateModule(templateType: string): string | undefined {
  return TEMPLATE_MODULES[templateType];
}
