/** The plugin that stored a health entry (identifier `plugin:<name>:<key>`), or null for any other identifier. */
export const healthEntryPlugin = (identifier: string | null | undefined): string | null =>
  /^plugin:(.+):[^:]*$/.exec(identifier ?? '')?.[1] ?? null;
