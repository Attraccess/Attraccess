import type { EmailTemplateRecord, EmailTemplateTranslationRecord } from '@attraccess/application-models';
import type { TransactionScope } from '../database/unit-of-work';

/** The unit of work a read joins. */
export type EmailTemplateReadContext = TransactionScope;

/** Earlier shipped values of plugin translations: locale -> key -> values (`PluginEmailTemplate.previousTranslations`). */
export type PreviousTranslations = Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;

/** The earlier values listed for one translation; own properties only, so a key like `constructor` finds nothing. */
export function earlierTranslations(
  previous: PreviousTranslations | undefined,
  locale: string,
  key: string,
): readonly string[] {
  const byKey = previous && Object.hasOwn(previous, locale) ? previous[locale] : undefined;
  return byKey && Object.hasOwn(byKey, key) ? byKey[key] : [];
}

export interface EmailTemplateContent {
  subject?: string;
  body?: string;
}

/** The texts a template is restored to, with the translations that ship with them. */
export interface EmailTemplateDefaults {
  subject: string;
  body: string;
  variables: string[];
}

/** Persistence of email templates and their translations. Keys are core template types or plugin keys. */
export const EMAIL_TEMPLATE_STORE = Symbol.for('attraccess.email-template.store');

export interface EmailTemplateStore {
  listTemplates(): Promise<EmailTemplateRecord[]>;
  findTemplate(type: string, context?: EmailTemplateReadContext): Promise<EmailTemplateRecord | null>;
  updateContent(type: string, content: EmailTemplateContent): Promise<void>;
  /** Restores subject, body and variables, then replaces all translations of the template with the shipped ones. */
  restoreDefaults(
    type: string,
    defaults: EmailTemplateDefaults,
    translations: EmailTemplateTranslationRecord[],
  ): Promise<void>;
  /**
   * Stores a plugin template and its shipped translations in one transaction when it is not stored yet; an existing
   * template gets its variable list updated, its body replaced when it still equals one of `previousBodies`, its
   * subject replaced when it still equals one of `previousSubjects`, and a
   * translation replaced by the declared one when it still equals one of `previousTranslations` (locale, key).
   * A concurrent seeding is a no-op instead of a conflict.
   */
  registerPluginTemplate(
    template: {
      type: string;
      previousBodies?: readonly string[];
      previousSubjects?: readonly string[];
      previousTranslations?: PreviousTranslations;
    } & EmailTemplateDefaults,
    translations: EmailTemplateTranslationRecord[],
  ): Promise<void>;
  /** Translations of a template, of one locale when given. */
  findTranslations(type: string, locale?: string): Promise<EmailTemplateTranslationRecord[]>;
  /**
   * Replaces all translations of one locale atomically. `alsoInTransaction` runs inside the same transaction with its
   * context (audit rows commit with the translations).
   */
  replaceTranslations(
    type: string,
    locale: string,
    entries: Array<{ key: string; value: string }>,
    alsoInTransaction?: (context: EmailTemplateReadContext) => Promise<void>,
  ): Promise<void>;
  deleteTranslations(type: string, locale: string): Promise<void>;
}
