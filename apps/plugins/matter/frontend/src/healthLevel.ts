// Levels of the health overview, shared by the Health cards.
import type { ConnectionSeverity } from './connectionStatus';

export type HealthLevel = 'ok' | 'warning' | 'danger' | 'unknown';

/** The chip colour of a level. */
export const HEALTH_LEVEL_COLOR = { ok: 'success', warning: 'warning', danger: 'danger', unknown: 'default' } as const;

/** The health level of a connection severity: not configured and connecting are neither healthy nor failing. */
export const connectionHealthLevel = (severity: ConnectionSeverity): HealthLevel =>
  severity === 'success' ? 'ok' : severity === 'warning' ? 'warning' : severity === 'danger' ? 'danger' : 'unknown';
