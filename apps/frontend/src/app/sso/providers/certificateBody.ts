/** A certificate without its PEM markers and white space, the way the API stores and compares it. */
export function certificateBody(certificate?: string | null): string {
  return (certificate ?? '').replace(/-----(?:BEGIN|END) CERTIFICATE-----/g, '').replace(/\s+/g, '');
}
