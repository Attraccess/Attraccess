// The names the converted nodes put their results under: `device`, and another one only where two results would meet.

const RESERVED = new Set(['resource', 'variables', 'flowError']);
const labelAt = (index: number): string => (index === 0 ? 'device' : `device${index + 1}`);

/** `apart`: pairs that need different labels. `taken`: names the flows use for other data. */
export function chooseLabels(
  producers: readonly string[],
  apart: ReadonlyMap<string, ReadonlySet<string>>,
  taken: (producer: string) => ReadonlySet<string>,
): Map<string, string> {
  const labels = new Map<string, string>();
  for (const producer of producers) {
    const used = new Set([...(apart.get(producer) ?? [])].map((other) => labels.get(other)));
    const names = taken(producer);
    let index = 0;
    while (used.has(labelAt(index)) || names.has(labelAt(index)) || RESERVED.has(labelAt(index))) index += 1;
    labels.set(producer, labelAt(index));
  }
  return labels;
}
