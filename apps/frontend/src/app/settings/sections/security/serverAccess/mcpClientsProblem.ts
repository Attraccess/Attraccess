export type McpClientsProblem = 'json' | 'list' | 'clientId' | 'redirectUris';

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/** https, or http on this computer; without fragment or credentials. */
function isAllowedRedirectUri(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > 2048 || value.includes('#')) return false;
  try {
    const url = new URL(value);
    if (url.username || url.password) return false;
    return url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTNAMES.has(url.hostname));
  } catch {
    return false;
  }
}

/** Why the API would refuse this list of MCP OAuth clients (its parseStaticClients), or null when it is fine. */
export function mcpClientsProblem(raw: string): McpClientsProblem | null {
  if (!raw.trim()) return null;
  let clients: unknown;
  try {
    clients = JSON.parse(raw);
  } catch {
    return 'json';
  }
  if (!Array.isArray(clients)) return 'list';
  const ids = new Set<string>();
  for (const entry of clients) {
    const { client_id: id, redirect_uris: uris } = (entry ?? {}) as Record<string, unknown>;
    if (typeof id !== 'string' || !/^[A-Za-z0-9._~-]{1,128}$/.test(id) || ids.has(id)) return 'clientId';
    ids.add(id);
    if (!Array.isArray(uris) || uris.length === 0 || !uris.every(isAllowedRedirectUri)) return 'redirectUris';
  }
  return null;
}
