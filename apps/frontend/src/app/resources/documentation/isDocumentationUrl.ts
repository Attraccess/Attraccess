import { isHttpUrl } from '../../../utils/isHttpUrl';

/**
 * Whether a documentation link can be opened: a full web address with `//`. A browser takes `https:example.com` on an
 * https page for a path of that page. Looser than the API's check, which has the final say on saving.
 */
export function isDocumentationUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim()) && isHttpUrl(value);
}
