import { isValidTopicFilter, topicMatchesFilter } from '@attraccess/shared';
import type { PayloadSample, ServerSamples, TopicSamples } from './serverSamples';

/** Something seen on the broker that a field can offer. */
export interface Suggestion {
  /** What the field gets. */
  value: string;
  /** Shown beside it, such as a value found at a path. */
  detail?: string;
}

/** Suggestions a field shows at once. */
export const MAX_SHOWN = 50;
/** Distinct values offered for a path. */
export const MAX_VALUES = 20;
/** Messages offered to fill in an action. */
export const MAX_RECENT_PAYLOADS = 5;
const MAX_PATHS = 100;

/** A value a single-line field can hold. */
const isValue = (sample: string | undefined): sample is string =>
  sample !== undefined && sample.trim() !== '' && !/[\r\n]/.test(sample);

const newestFirst = (samples: ServerSamples): TopicSamples[] => [...samples.topics.values()].reverse();

/** The topics a field names: one topic, or all that its filter matches when it has wildcards. */
function topicsOn(samples: ServerSamples, topic: string): TopicSamples[] {
  const name = topic.trim();
  if (/[+#]/.test(name) && isValidTopicFilter(name)) {
    return newestFirst(samples).filter((seen) => topicMatchesFilter(name, seen.topic));
  }
  const seen = samples.topics.get(name);
  return seen ? [seen] : [];
}

function payloadsOn(samples: ServerSamples, topic: string): PayloadSample[] {
  return topicsOn(samples, topic)
    .flatMap(({ payloads }) => payloads)
    .sort((a, b) => b.receivedAt - a.receivedAt);
}

/** Every topic seen, the most recent first. */
export function topicSuggestions(samples: ServerSamples): Suggestion[] {
  return newestFirst(samples).map(({ topic }) => ({ value: topic }));
}

/** The paths into the JSON messages on a topic, each with the value it last had. */
export function pathSuggestions(samples: ServerSamples, topic: string): Suggestion[] {
  const found = new Map<string, Suggestion>();
  for (const { values } of payloadsOn(samples, topic)) {
    for (const { path, sample } of values) {
      if (path !== null && !found.has(path)) found.set(path, { value: path, detail: sample });
    }
    if (found.size >= MAX_PATHS) break;
  }
  return [...found.values()].slice(0, MAX_PATHS);
}

/**
 * The distinct values at a path of the messages on a topic, the most recent first; the whole message without a path.
 * A value over several lines cannot be one of a single-line field.
 */
export function valueSuggestions(samples: ServerSamples, topic: string, path: string): Suggestion[] {
  const wanted = path.trim() === '' ? null : path.trim();
  const found = new Set<string>();
  for (const { values } of payloadsOn(samples, topic)) {
    const sample = values.find((value) => value.path === wanted)?.sample;
    if (isValue(sample)) found.add(sample);
    if (found.size >= MAX_VALUES) break;
  }
  return [...found].map((value) => ({ value }));
}

/** The last distinct messages on a topic, the most recent first. */
export function recentPayloads(samples: ServerSamples, topic: string): string[] {
  const found = new Set<string>();
  for (const { text } of payloadsOn(samples, topic)) {
    if (text.trim() !== '') found.add(text);
    if (found.size >= MAX_RECENT_PAYLOADS) break;
  }
  return [...found];
}

/** What a field suggests, by the connection it is bound to: its server's samples are the only ones it sees. */
export type SuggestionSource =
  | { connectionId: string | null; kind: 'topics' }
  | { connectionId: string | null; kind: 'paths'; topic: string }
  | { connectionId: string | null; kind: 'values'; topic: string; path: string };

/** The suggestions of a source, from the samples of its connection's server. */
export function suggestionsOf(samples: ServerSamples, source: SuggestionSource): Suggestion[] {
  switch (source.kind) {
    case 'topics':
      return topicSuggestions(samples);
    case 'paths':
      return pathSuggestions(samples, source.topic);
    case 'values':
      return valueSuggestions(samples, source.topic, source.path);
  }
}

/** Whether a source has anything to suggest: it stops at the first suggestion instead of listing them all. */
export function hasSuggestions(samples: ServerSamples, source: SuggestionSource): boolean {
  if (source.kind === 'topics') return samples.topics.size > 0;
  const wanted = source.kind === 'values' && source.path.trim() !== '' ? source.path.trim() : null;
  return topicsOn(samples, source.topic).some(({ payloads }) =>
    payloads.some(({ values }) =>
      source.kind === 'paths'
        ? values.some(({ path }) => path !== null)
        : isValue(values.find(({ path }) => path === wanted)?.sample),
    ),
  );
}

/**
 * What a field shows for its text: the suggestions that contain it (case ignored), or all of them when it already is
 * one, so that another one can be picked.
 */
export function shownSuggestions(suggestions: readonly Suggestion[], text: string): readonly Suggestion[] {
  const needle = text.trim().toLowerCase();
  const isPicked = suggestions.some(({ value }) => value === text);
  const shown =
    needle === '' || isPicked ? suggestions : suggestions.filter(({ value }) => value.toLowerCase().includes(needle));
  return shown.length > MAX_SHOWN ? shown.slice(0, MAX_SHOWN) : shown;
}

/** A long text cut for a list; the field still gets all of it. */
export function shortened(text: string, length = 80): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > length ? `${line.slice(0, length - 1)}…` : line;
}
