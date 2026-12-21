/** The key a device step puts its result under when its "Name of the result" is not set (as the API does). */
const DEFAULT_DEVICE_RESULT_KEY = 'device';

interface FlowStep {
  type?: string;
  data: Record<string, unknown>;
}

/**
 * The title of the step that puts its result under each top-level key of the data: device steps put theirs under their
 * "Name of the result" setting. A key that several steps of different kinds share is left out, as the data does not
 * tell which of them wrote it.
 */
export function stepTitlesByResultKey(
  steps: readonly FlowStep[],
  titleOf: (type: string) => string,
): Map<string, string> {
  const titles = new Map<string, Set<string>>();
  for (const step of steps) {
    if (!step.type?.includes('.device.')) continue;
    const key = step.data.label ?? DEFAULT_DEVICE_RESULT_KEY;
    if (typeof key !== 'string' || key === '') continue;
    titles.set(key, (titles.get(key) ?? new Set()).add(titleOf(step.type)));
  }
  return new Map([...titles].flatMap(([key, found]) => (found.size === 1 ? [[key, [...found][0]] as const] : [])));
}
