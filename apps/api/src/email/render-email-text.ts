import * as Handlebars from 'handlebars';

/** The recipient's text for a translation key, or undefined to use the template's own. */
type TranslationLookup = (key: string) => string | undefined;

function render(source: string, context: Record<string, unknown>, lookup: TranslationLookup, html: boolean): string {
  const valueOf = (value: unknown) => (html ? Handlebars.escapeExpression(String(value ?? '')) : String(value ?? ''));
  const t = (key: string, defaultValue: string, options: Handlebars.HelperOptions) => {
    const raw = lookup(key) || (typeof defaultValue === 'string' ? defaultValue : '');
    const hash = options?.hash ?? {};
    const result = raw.replace(/\{(\w+(?:\.\w+)*)\}/g, (_: string, name: string) =>
      Object.hasOwn(hash, name) ? valueOf(hash[name]) : `{${name}}`,
    );
    return new Handlebars.SafeString(result);
  };
  return Handlebars.compile(source, { noEscape: !html })(context, { helpers: { t } });
}

/** A subject is plain text: a mail client shows it as it is, so nothing is escaped for HTML. */
export function renderEmailSubject(
  subject: string,
  context: Record<string, unknown>,
  lookup: TranslationLookup,
): string {
  return render(subject, context, lookup, false);
}

/** The body is HTML: every value is escaped. */
export function renderEmailBody(body: string, context: Record<string, unknown>, lookup: TranslationLookup): string {
  return render(body, context, lookup, true);
}

/** A subject is one header line, whatever the names in it contain. A plugin may leave the subject out. */
export function singleLine(subject: string | undefined): string {
  return (subject ?? '').replace(/[\r\n\v\f\u0085\u2028\u2029]+/g, ' ');
}
