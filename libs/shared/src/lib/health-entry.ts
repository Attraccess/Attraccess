/**
 * The plugin that stored a health entry (identifier `plugin:<name>:<key>`), or null for any other identifier. An official
 * plugin from npm is stored as `@attraccess/plugin-printers` and named `printers`, as when it was uploaded.
 */
export const healthEntryPlugin = (identifier: string | null | undefined): string | null =>
  /^plugin:(?:@attraccess\/plugin-)?(.+):[^:]*$/.exec(identifier ?? '')?.[1] ?? null;
