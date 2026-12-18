import type { ReactNode } from 'react';

/**
 * Calls a plugin's `render()` in its own render, so that a throw happens inside the error boundary around it (as in
 * `PluginSlot`): called by the host, it would throw past the boundary and take the page with it.
 */
export function PluginRender({ render }: Readonly<{ render: () => ReactNode }>) {
  return <>{render()}</>;
}
