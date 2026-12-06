import {
  COMPATIBILITY_TABLE,
  HEADER_ATTRACCESS_VERSION,
  HEADER_AUTHORIZATION,
  HEADER_PLUGIN_VERSION,
  HEADER_SIDECAR_VERSION,
  HEADER_WIRE_VERSION,
} from '@attraccess/matter-contract';
import { TEST_TOKEN } from './config';

const entry = COMPATIBILITY_TABLE[0];

export function validHeaders(overrides: Record<string, string | undefined> = {}): Record<string, string> {
  const headers: Record<string, string | undefined> = {
    [HEADER_WIRE_VERSION]: '1',
    [HEADER_ATTRACCESS_VERSION]: '2.0.0',
    [HEADER_PLUGIN_VERSION]: entry.plugin,
    [HEADER_SIDECAR_VERSION]: entry.sidecar,
    [HEADER_AUTHORIZATION]: `Bearer ${TEST_TOKEN}`,
    ...overrides,
  };
  return Object.fromEntries(Object.entries(headers).filter(([, value]) => value !== undefined)) as Record<
    string,
    string
  >;
}
