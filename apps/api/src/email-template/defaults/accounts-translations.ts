import { EmailTemplateType } from '@attraccess/application-models';
import type { ShippedTranslation } from '../email-defaults';

const COPY_LINK_DE = 'Oder kopieren Sie diesen Link in Ihren Browser:<br /><a href="{url}">{url}</a>';

export const accessChangeTranslations: ShippedTranslation[] = [
  { templateType: EmailTemplateType.ACCESS_CHANGE, locale: 'de', key: 'greeting', value: 'Hallo {name},' },
  { templateType: EmailTemplateType.ACCESS_CHANGE, locale: 'de', key: 'button', value: 'Details ansehen' },
  { templateType: EmailTemplateType.ACCESS_CHANGE, locale: 'de', key: 'copy_link', value: COPY_LINK_DE },
  {
    templateType: EmailTemplateType.ACCESS_CHANGE,
    locale: 'de',
    key: 'footer',
    value: 'Sie erhalten diese E-Mail, weil Benachrichtigungen über Zugriffsänderungen für Ihr Konto aktiviert sind.',
  },
];

export const verifyEmailTranslations: ShippedTranslation[] = [
  { templateType: EmailTemplateType.VERIFY_EMAIL, locale: 'de', key: 'greeting', value: 'Hallo {name},' },
  {
    templateType: EmailTemplateType.VERIFY_EMAIL,
    locale: 'de',
    key: 'body',
    value: 'Bitte bestätigen Sie Ihre E-Mail-Adresse, um Ihr Attraccess-Konto zu aktivieren.',
  },
  { templateType: EmailTemplateType.VERIFY_EMAIL, locale: 'de', key: 'button', value: 'E-Mail bestätigen' },
  { templateType: EmailTemplateType.VERIFY_EMAIL, locale: 'de', key: 'copy_link', value: COPY_LINK_DE },
  {
    templateType: EmailTemplateType.VERIFY_EMAIL,
    locale: 'de',
    key: 'footer',
    value: 'Wenn Sie kein Konto erstellt haben, können Sie diese E-Mail ignorieren.',
  },
  {
    templateType: EmailTemplateType.VERIFY_EMAIL,
    locale: 'de',
    key: 'subject',
    value: 'Bestätigen Sie Ihre E-Mail-Adresse',
  },
];

export const deleteAccountConfirmationTranslations: ShippedTranslation[] = [
  {
    templateType: EmailTemplateType.DELETE_ACCOUNT_CONFIRMATION,
    locale: 'de',
    key: 'greeting',
    value: 'Hallo {name},',
  },
  {
    templateType: EmailTemplateType.DELETE_ACCOUNT_CONFIRMATION,
    locale: 'de',
    key: 'body',
    value:
      'Wir haben eine Anfrage erhalten, Ihr Konto zu löschen. Klicken Sie auf den Button unten, um zu bestätigen. Diese Aktion kann nicht rückgängig gemacht werden.',
  },
  {
    templateType: EmailTemplateType.DELETE_ACCOUNT_CONFIRMATION,
    locale: 'de',
    key: 'button',
    value: 'Löschung bestätigen',
  },
  { templateType: EmailTemplateType.DELETE_ACCOUNT_CONFIRMATION, locale: 'de', key: 'copy_link', value: COPY_LINK_DE },
  {
    templateType: EmailTemplateType.DELETE_ACCOUNT_CONFIRMATION,
    locale: 'de',
    key: 'footer',
    value: 'Wenn Sie keine Kontolöschung angefordert haben, können Sie diese E-Mail ignorieren.',
  },
  {
    templateType: EmailTemplateType.DELETE_ACCOUNT_CONFIRMATION,
    locale: 'de',
    key: 'subject',
    value: 'Kontolöschung bestätigen',
  },
];

export const passwordChangedTranslations: ShippedTranslation[] = [
  { templateType: EmailTemplateType.PASSWORD_CHANGED, locale: 'de', key: 'greeting', value: 'Hallo {name},' },
  {
    templateType: EmailTemplateType.PASSWORD_CHANGED,
    locale: 'de',
    key: 'body',
    value: 'Dies ist eine Bestätigung, dass das Passwort für Ihr Konto ({email}) geändert wurde.',
  },
  {
    templateType: EmailTemplateType.PASSWORD_CHANGED,
    locale: 'de',
    key: 'footer',
    value:
      'Wenn Sie diese Änderung nicht vorgenommen haben, setzen Sie Ihr Passwort sofort zurück und kontaktieren Sie den Support.',
  },
  {
    templateType: EmailTemplateType.PASSWORD_CHANGED,
    locale: 'de',
    key: 'subject',
    value: 'Ihr Passwort wurde geändert',
  },
];

export const userInvitationTranslations: ShippedTranslation[] = [
  { templateType: EmailTemplateType.USER_INVITATION, locale: 'de', key: 'greeting', value: 'Hallo {name},' },
  {
    templateType: EmailTemplateType.USER_INVITATION,
    locale: 'de',
    key: 'body',
    value: 'Sie wurden eingeladen, Attraccess beizutreten. Nehmen Sie Ihre Einladung an, um loszulegen.',
  },
  { templateType: EmailTemplateType.USER_INVITATION, locale: 'de', key: 'button', value: 'Einladung annehmen' },
  { templateType: EmailTemplateType.USER_INVITATION, locale: 'de', key: 'copy_link', value: COPY_LINK_DE },
  {
    templateType: EmailTemplateType.USER_INVITATION,
    locale: 'de',
    key: 'subject',
    value: 'Sie wurden zu Attraccess eingeladen!',
  },
];

export const usernameChangedTranslations: ShippedTranslation[] = [
  { templateType: EmailTemplateType.USERNAME_CHANGED, locale: 'de', key: 'greeting', value: 'Hallo {name},' },
  {
    templateType: EmailTemplateType.USERNAME_CHANGED,
    locale: 'de',
    key: 'body',
    value: 'Ihr Benutzername wurde von <strong>{from}</strong> zu <strong>{to}</strong> geändert.',
  },
  {
    templateType: EmailTemplateType.USERNAME_CHANGED,
    locale: 'de',
    key: 'footer',
    value: 'Wenn Sie diese Änderung nicht vorgenommen haben, kontaktieren Sie bitte sofort den Support.',
  },
  {
    templateType: EmailTemplateType.USERNAME_CHANGED,
    locale: 'de',
    key: 'subject',
    value: 'Ihr Benutzername wurde geändert',
  },
];

export const resetPasswordTranslations: ShippedTranslation[] = [
  { templateType: EmailTemplateType.RESET_PASSWORD, locale: 'de', key: 'greeting', value: 'Hallo {name},' },
  {
    templateType: EmailTemplateType.RESET_PASSWORD,
    locale: 'de',
    key: 'body',
    value:
      'Wir haben eine Anfrage erhalten, Ihr Passwort zurückzusetzen. Klicken Sie auf den Button unten, um fortzufahren.',
  },
  { templateType: EmailTemplateType.RESET_PASSWORD, locale: 'de', key: 'button', value: 'Passwort zurücksetzen' },
  { templateType: EmailTemplateType.RESET_PASSWORD, locale: 'de', key: 'copy_link', value: COPY_LINK_DE },
  {
    templateType: EmailTemplateType.RESET_PASSWORD,
    locale: 'de',
    key: 'footer',
    value: 'Wenn Sie kein Passwort-Reset angefordert haben, können Sie diese E-Mail ignorieren.',
  },
  {
    templateType: EmailTemplateType.RESET_PASSWORD,
    locale: 'de',
    key: 'subject',
    value: 'Setzen Sie Ihr Passwort zurück',
  },
];

export const projectInvitationTranslations: ShippedTranslation[] = [
  { templateType: EmailTemplateType.PROJECT_INVITATION, locale: 'de', key: 'greeting', value: 'Hallo {name},' },
  {
    templateType: EmailTemplateType.PROJECT_INVITATION,
    locale: 'de',
    key: 'body',
    value:
      '{inviter} hat Sie eingeladen, dem Projekt <strong>{project}</strong> als <strong>{role}</strong> beizutreten.',
  },
  { templateType: EmailTemplateType.PROJECT_INVITATION, locale: 'de', key: 'button', value: 'Einladung ansehen' },
  {
    templateType: EmailTemplateType.PROJECT_INVITATION,
    locale: 'de',
    key: 'invitation_id',
    value: 'Einladungs-ID: {id}',
  },
  {
    templateType: EmailTemplateType.PROJECT_INVITATION,
    locale: 'de',
    key: 'subject',
    value: 'Sie wurden zu {project} eingeladen',
  },
];

export const securityNoticeTranslations: ShippedTranslation[] = [
  { templateType: EmailTemplateType.SECURITY_NOTICE, locale: 'de', key: 'greeting', value: 'Hallo {name},' },
  { templateType: EmailTemplateType.SECURITY_NOTICE, locale: 'de', key: 'button', value: 'Details ansehen' },
];

export const systemAlertTranslations: ShippedTranslation[] = [
  { templateType: EmailTemplateType.SYSTEM_ALERT, locale: 'de', key: 'greeting', value: 'Hallo {name},' },
  { templateType: EmailTemplateType.SYSTEM_ALERT, locale: 'de', key: 'detail_label', value: 'Fehler: {detail}' },
  {
    templateType: EmailTemplateType.SYSTEM_ALERT,
    locale: 'de',
    key: 'first_seen',
    value: 'Zuerst aufgetreten: {time}',
  },
  { templateType: EmailTemplateType.SYSTEM_ALERT, locale: 'de', key: 'occurrences', value: 'Vorkommen: {count}' },
  { templateType: EmailTemplateType.SYSTEM_ALERT, locale: 'de', key: 'button', value: 'Jetzt beheben' },
  {
    templateType: EmailTemplateType.SYSTEM_ALERT,
    locale: 'de',
    key: 'footer',
    value:
      'Sie erhalten diese Systemwarnung, weil Sie dieses Problem beheben können. Sie erhalten einmal täglich eine Erinnerung, solange das Problem besteht. Sie können diese E-Mails unter Konto → Benachrichtigungen abschalten.',
  },
];

export const ssoAccessRemovedTranslations: ShippedTranslation[] = [
  {
    templateType: EmailTemplateType.SSO_ACCESS_REMOVED,
    locale: 'de',
    key: 'greeting',
    value: 'Hallo {name},',
  },
  {
    templateType: EmailTemplateType.SSO_ACCESS_REMOVED,
    locale: 'de',
    key: 'body',
    value:
      'Die Anmeldung mit Ihrem Organisationskonto wurde von Ihrem Konto entfernt. Legen Sie ein Passwort fest, um sich weiterhin anmelden zu können.',
  },
  {
    templateType: EmailTemplateType.SSO_ACCESS_REMOVED,
    locale: 'de',
    key: 'button',
    value: 'Passwort festlegen',
  },
  {
    templateType: EmailTemplateType.SSO_ACCESS_REMOVED,
    locale: 'de',
    key: 'copy_link',
    value: COPY_LINK_DE,
  },
  {
    templateType: EmailTemplateType.SSO_ACCESS_REMOVED,
    locale: 'de',
    key: 'footer',
    value:
      'Dieser Link ist 24 Stunden gültig. Danach erhalten Sie über „Passwort vergessen?“ auf der Anmeldeseite einen neuen.',
  },
  {
    templateType: EmailTemplateType.SSO_ACCESS_REMOVED,
    locale: 'de',
    key: 'subject',
    value: 'Legen Sie ein Passwort für Ihr Konto fest',
  },
];
