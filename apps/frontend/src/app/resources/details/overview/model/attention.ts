import type { SectionAttentionItem, SectionState } from './types';

const RANK: Record<SectionAttentionItem['severity'], number> = { danger: 0, warning: 1, accent: 2 };

/** Most urgent first; items of equal severity keep their section order. */
export function bySeverity<T extends SectionAttentionItem>(items: T[]): T[] {
  return [...items].sort((a, b) => RANK[a.severity] - RANK[b.severity]);
}

/** The colour of a count: the most urgent severity among the items, none for notes that only suggest something. */
export function attentionTone(items: SectionAttentionItem[]): 'danger' | 'warning' | undefined {
  if (items.some((item) => item.severity === 'danger')) return 'danger';
  return items.some((item) => item.severity === 'warning') ? 'warning' : undefined;
}

/** A section's state with its summary badge taken from its attention items. */
export function withAttention(state: SectionState, attention: SectionAttentionItem[]): SectionState {
  if (!attention.length || !state.summary) return { ...state, attention };
  return {
    ...state,
    attention,
    summary: { ...state.summary, count: attention.length, tone: attentionTone(attention) },
  };
}
