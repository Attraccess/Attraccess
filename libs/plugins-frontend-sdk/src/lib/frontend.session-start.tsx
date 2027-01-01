import { createContext, useContext, type ComponentType, type Context, type ReactNode } from 'react';

export interface PluginSessionStartProps {
  resourceId: number;
  /** The signed-in person has a running session on the resource: just started here, or running already. */
  onSession: () => void;
}

// As for the live updates: every plugin bundles its own copy of the SDK, so the copies share one context object.
const contextKey = Symbol.for('attraccess.plugin.session-start.context');
const contexts = globalThis as typeof globalThis & {
  [contextKey]?: Context<ComponentType<PluginSessionStartProps> | null>;
};
const SessionStartContext = (contexts[contextKey] ??= createContext<ComponentType<PluginSessionStartProps> | null>(
  null,
));

/** Host integration only: the piece of the host that starts a session. */
export function PluginSessionStartProvider({
  component,
  children,
}: {
  component: ComponentType<PluginSessionStartProps>;
  children: ReactNode;
}) {
  return <SessionStartContext.Provider value={component}>{children}</SessionStartContext.Provider>;
}

/**
 * The host's own way to start a session on a resource, inside a page or dialog of a plugin: with introductions,
 * supervision, projects, notes, forms, costs, maintenance, take-over and what other plugins ask. A host that does not
 * offer it shows the `fallback`, usually a link to the page of the resource.
 */
export function PluginSessionStart({ fallback, ...props }: PluginSessionStartProps & { fallback: ReactNode }) {
  const HostSessionStart = useContext(SessionStartContext);
  return HostSessionStart ? <HostSessionStart {...props} /> : fallback;
}
