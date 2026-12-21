import { flattenInputData } from './flattenInputData';
import { formatSampleValue } from './formatSampleValue';
import { formatTemplatePath, type PathSegment } from './templatePath';

export interface InsertValueItem {
  /** Unique in the picker. */
  id: string;
  /** The path in template syntax, inserted as `{{path}}`. */
  path: string;
  label: string;
  /** A preview of the value; empty when there is none. */
  sample: string;
}

export interface InsertValueSection {
  id: string;
  title: string;
  items: InsertValueItem[];
}

export type VariableScope = 'flow' | 'resource' | 'global';

export interface InsertableVariable {
  scope: VariableScope;
  key: string;
  value: unknown;
}

export interface InsertValueTexts {
  /** Title of the section with the single values at the top of the input data. */
  inputTitle: string;
  resourceTitle: string;
  variableTitles: Record<VariableScope, string>;
  /** A readable name for a key, when one is known. */
  keyLabel: (key: string) => string | undefined;
  /** Title of the section with the values a step of the flow put under `key`, e.g. `Device state changed "device"`. */
  stepSectionTitle: (stepTitle: string, key: string) => string;
}

export interface InsertValueSources {
  /** The data that reached the node; undefined when there is none. */
  input: unknown;
  variables: readonly InsertableVariable[];
  /** Whether runs of the flow have a resource (`resource.*`). */
  hasResource: boolean;
  /** The title of the step of the flow that puts its result under a top-level key, by that key. */
  stepTitles?: ReadonlyMap<string, string>;
  texts: InsertValueTexts;
}

/** The fields the flow engine puts in `resource` for a run with a resource. */
const RESOURCE_FIELDS = ['id', 'name', 'type'] as const;
const VARIABLE_SCOPES: readonly VariableScope[] = ['flow', 'resource', 'global'];
/** Added by the engine to every run; listed in their own sections. */
const ENGINE_KEYS = new Set(['resource', 'variables']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function labelOf(segments: readonly PathSegment[], texts: InsertValueTexts): string {
  return segments
    .map((segment) => (typeof segment === 'number' ? `#${segment + 1}` : (texts.keyLabel(segment) ?? segment)))
    .join(' › ');
}

function groupTitle(key: string, stepTitles: ReadonlyMap<string, string>, texts: InsertValueTexts): string {
  const stepTitle = stepTitles.get(key);
  if (stepTitle !== undefined) return texts.stepSectionTitle(stepTitle, key);
  return texts.keyLabel(key) ?? key;
}

function inputSections(
  input: unknown,
  stepTitles: ReadonlyMap<string, string>,
  texts: InsertValueTexts,
): InsertValueSection[] {
  if (!isRecord(input)) return [];
  const general: InsertValueItem[] = [];
  const groups = new Map<string, InsertValueItem[]>();
  for (const leaf of flattenInputData(input)) {
    const [top, ...rest] = leaf.segments;
    if (ENGINE_KEYS.has(String(top))) continue;
    const item = {
      id: `input:${leaf.path}`,
      path: leaf.path,
      label: labelOf(rest.length ? rest : leaf.segments, texts),
      sample: formatSampleValue(leaf.value),
    };
    if (rest.length === 0) general.push(item);
    else groups.set(String(top), [...(groups.get(String(top)) ?? []), item]);
  }
  return [
    ...(general.length ? [{ id: 'input', title: texts.inputTitle, items: general }] : []),
    ...[...groups].map(([key, items]) => ({ id: `input.${key}`, title: groupTitle(key, stepTitles, texts), items })),
  ];
}

function resourceSection(input: unknown, texts: InsertValueTexts): InsertValueSection {
  const resource = isRecord(input) && isRecord(input.resource) ? input.resource : {};
  const items: InsertValueItem[] = RESOURCE_FIELDS.map((field) => ({
    id: `resource:${field}`,
    path: `resource.${field}`,
    label: labelOf([field], texts),
    sample: formatSampleValue(resource[field]),
  }));
  for (const leaf of flattenInputData({ resource: { metadata: resource.metadata } })) {
    items.push({
      id: `resource:${leaf.path}`,
      path: leaf.path,
      label: labelOf(leaf.segments.slice(1), texts),
      sample: formatSampleValue(leaf.value),
    });
  }
  return { id: 'resource', title: texts.resourceTitle, items };
}

function variableSections(variables: readonly InsertableVariable[], texts: InsertValueTexts): InsertValueSection[] {
  return VARIABLE_SCOPES.map((scope) => ({
    id: `variables.${scope}`,
    title: texts.variableTitles[scope],
    items: variables
      .filter((variable) => variable.scope === scope)
      .flatMap((variable) => {
        const path = formatTemplatePath(['variables', scope, variable.key]);
        return path === null
          ? []
          : [{ id: `variables:${path}`, path, label: variable.key, sample: formatSampleValue(variable.value) }];
      }),
  })).filter((section) => section.items.length > 0);
}

/**
 * What the picker offers, in this order: the values of the input data (grouped by their top-level key), the fields of
 * the resource, and the variables of the flow, the resource and global ones.
 */
export function buildInsertValueSections(sources: InsertValueSources): InsertValueSection[] {
  const { input, variables, hasResource, stepTitles = new Map<string, string>(), texts } = sources;
  return [
    ...inputSections(input, stepTitles, texts),
    ...(hasResource ? [resourceSection(input, texts)] : []),
    ...variableSections(variables, texts),
  ];
}
