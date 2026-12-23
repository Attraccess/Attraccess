/** The origin `entry` names, as the API accepts it: http(s), no wildcard, path, query, fragment or credentials. Else null. */
export function exactOrigin(entry: string): string | null {
  if (entry.includes('*')) return null;
  try {
    const url = new URL(entry);
    const isBare = url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password;
    return isBare && (url.protocol === 'http:' || url.protocol === 'https:') ? url.origin : null;
  } catch {
    return null;
  }
}
