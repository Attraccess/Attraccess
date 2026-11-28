/**
 * The one sidebar entry to highlight for `pathname`: the internal href that matches it at a
 * path-segment boundary, with the longest href winning. `/reservations/manage` therefore
 * highlights only "Manage reservations", while `/reservations/42` still highlights its parent
 * "My reservations" (ATT-1443). Returns undefined when no entry matches.
 */
export function activeSidebarHref(hrefs: readonly string[], pathname: string): string | undefined {
  let active: string | undefined;
  for (const href of hrefs) {
    const matches = pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
    if (matches && (active === undefined || href.length > active.length)) active = href;
  }
  return active;
}
