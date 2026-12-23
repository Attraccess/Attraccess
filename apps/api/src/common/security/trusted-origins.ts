/** Reduces a configured application URL (any path allowed) to its origin. */
export function originOfUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

/** Exact origins only: no wildcards, no path, query or fragment. */
export function parseTrustedOrigins(entries: readonly string[], onInvalid: (entry: string) => void): string[] {
  const origins: string[] = [];
  for (const entry of entries.map((item) => item.trim())) {
    if (!entry) continue;
    let origin: string | null = null;
    if (!entry.includes('*')) {
      try {
        const url = new URL(entry);
        const bare = url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password;
        if (bare && (url.protocol === 'http:' || url.protocol === 'https:')) origin = url.origin;
      } catch {
        // reported below
      }
    }
    if (origin) origins.push(origin);
    else onInvalid(entry);
  }
  return origins;
}
