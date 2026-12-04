// The number of pages a paged data table has; at least one, so an empty table still shows page 1
// FEATURE: paged tables page the same way

export function pageCount(totalItems: number, pageSize: number) {
  return Math.max(1, Math.ceil(totalItems / pageSize));
}
