import { Logger } from '@nestjs/common';
import { serverSettings } from '../settings/server-settings';
import { parseStaticClients, type StaticOAuthClient } from './mcp-oauth-rules';

const logger = new Logger('McpOAuthClients');

let parsed: { raw: string; clients: ReadonlyMap<string, StaticOAuthClient> } = { raw: '', clients: new Map() };

/** The MCP clients an administrator registered in Settings, by client id. Parsed once per saved value. */
export function preRegisteredMcpClients(): ReadonlyMap<string, StaticOAuthClient> {
  const raw = serverSettings().mcpOauthClients;
  if (raw === parsed.raw) return parsed.clients;
  const clients = new Map<string, StaticOAuthClient>();
  try {
    for (const client of parseStaticClients(raw)) clients.set(client.clientId, client);
  } catch (error) {
    logger.error(`Ignoring the pre-registered MCP clients: ${(error as Error).message}`);
  }
  parsed = { raw, clients };
  return clients;
}
