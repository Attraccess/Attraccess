export const LICENSE_CONTACT_EMAIL = 'contact@attraccess.com';

export interface LicenseRequestDetails {
  /** Left out of the mail while the instance has none (license server off or not reached yet). */
  instanceId?: string | null;
  /** The Application URL; left out while it is not known. */
  url?: string | null;
}

/** A `mailto:` link that asks for a license, in the language of `t`. The sender fills in the empty lines. */
export function licenseRequestMailto(t: (key: string) => string, { instanceId, url }: LicenseRequestDetails): string {
  const known = (label: string, value: string | null | undefined) => (value ? [`${t(label)}: ${value}`] : []);
  const lines = [
    t('mail.greeting'),
    '',
    t('mail.request'),
    '',
    ...known('mail.instanceId', instanceId),
    ...known('mail.address', url),
    `${t('mail.purpose')}: `,
    `${t('mail.organization')}: `,
    `${t('mail.size')}: `,
    `${t('mail.features')}: `,
  ];
  // RFC 6068: percent-encoded, with CRLF line breaks. `URLSearchParams` would write spaces as "+".
  const subject = encodeURIComponent(t('mail.subject'));
  return `mailto:${LICENSE_CONTACT_EMAIL}?subject=${subject}&body=${encodeURIComponent(lines.join('\r\n'))}`;
}
