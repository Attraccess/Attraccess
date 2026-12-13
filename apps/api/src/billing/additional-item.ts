/** The extra item a "set additional items" flow node adds to a bill, as configured: what the price pages show. */
export function additionalItemOf({ data }: { data: object }): { name: string; unitPrice: number; quantity: number } {
  const { name, unitPrice, quantity } = data as Record<string, unknown>;
  return {
    name: String(name ?? ''),
    unitPrice: Number(unitPrice ?? 0) || 0,
    quantity: Number(quantity ?? 0) || 0,
  };
}
