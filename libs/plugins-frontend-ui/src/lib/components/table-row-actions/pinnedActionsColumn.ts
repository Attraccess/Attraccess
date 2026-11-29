// Classes that keep a table's actions column at its right edge while the other columns scroll sideways
// FEATURE: the row menu of a wide table stays in reach

/** For the last `TableColumn`, the one holding `TableActionsColumnHeader`, of a table that can scroll sideways. */
export const PINNED_ACTIONS_COLUMN_CLASS = 'sticky right-0 z-10 bg-surface-secondary';

/**
 * For the `TableCell` holding `TableRowActions` in such a table: opaque, and shaded towards the columns that scroll
 * behind it. The row hover mixes HeroUI's translucent tint (surface at 40% on the table) into one opaque colour.
 */
export const PINNED_ACTIONS_CELL_CLASS =
  'sticky right-0 z-10 bg-surface shadow-[-10px_0_10px_-10px_rgb(0_0_0/0.35)] ' +
  '[tr:hover_&]:bg-[color-mix(in_srgb,var(--surface)_40%,var(--surface-secondary))]';
