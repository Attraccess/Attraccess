import type { NotificationRecipient } from '@attraccess/application-models';
import { getSupportedDeviceLanguage } from '@attraccess/shared';
import type { SettingsService } from '../settings/settings.service';

/** Project roles as the web app names them ("Betrachter" is apps/frontend/src/app/projects/de.json). */
const PROJECT_ROLES: Record<'en' | 'de', Record<string, string>> = {
  en: { viewer: 'viewer' },
  de: { viewer: 'Betrachter' },
};

/** The layout's footer link: translations are per template, the layout has none of its own. */
const NOTIFICATION_PREFERENCES: Record<'en' | 'de', string> = {
  en: 'Notification preferences',
  de: 'Benachrichtigungseinstellungen',
};

/** The language a recipient reads their e-mails in. */
async function recipientLanguage(settings: Pick<SettingsService, 'resolveLanguage'>, user: NotificationRecipient) {
  return getSupportedDeviceLanguage(user.locale) ?? (await settings.resolveLanguage(user.locale));
}

/** A role as the recipient reads it; the stored value is the English role key. */
export async function projectRoleLabel(
  settings: Pick<SettingsService, 'resolveLanguage'>,
  user: NotificationRecipient,
  role: string,
): Promise<string> {
  return PROJECT_ROLES[await recipientLanguage(settings, user)][role] ?? role;
}

export async function notificationPreferencesLabel(
  settings: Pick<SettingsService, 'resolveLanguage'>,
  user: NotificationRecipient,
): Promise<string> {
  return NOTIFICATION_PREFERENCES[await recipientLanguage(settings, user)];
}
