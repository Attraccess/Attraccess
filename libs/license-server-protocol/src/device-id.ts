/**
 * The Licenso device identifier of an instance: its URL without the scheme. Server and instance must derive it the same
 * way, since a license key is bound to it. An instance without URL gets `unknown`.
 */
export function buildLicensoDeviceId(source?: string | null): string {
  if (!source) {
    return 'unknown';
  }
  return source.replace('https://', '').replace('http://', '');
}
