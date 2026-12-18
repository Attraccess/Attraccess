import { filenameToUrl } from '../api';

/**
 * The picture of a resource without an uploaded one: the Attraccess logo on a neutral square. The Touch reader embeds
 * the same composition; both come from scripts/generate-default-resource-picture.mjs.
 */
export const DEFAULT_RESOURCE_PICTURE = '/resource-no-picture.png';

/** The picture to show for a resource: its uploaded one, or the default picture. */
export function resourcePictureUrl(imageFilename?: string | null): string {
  return filenameToUrl(imageFilename ?? undefined) ?? DEFAULT_RESOURCE_PICTURE;
}
