/** Query parameter naming the session in the QR code. Not a secret: joining needs the shown code. */
export const MASS_INTRODUCTION_PARAM = 'massIntroduction';

/**
 * Where the QR code of a mass introduction points, on the web and on a reader: the resource's details page, or the
 * resource overview for a group (`resourceId` null; its page is an editor for managers).
 */
export function massIntroductionPath(resourceId: number | null, publicId: string): string {
  const path = resourceId === null ? '/resources' : `/resources/${resourceId}`;
  return `${path}?${MASS_INTRODUCTION_PARAM}=${encodeURIComponent(publicId)}`;
}
