import type { SectionAttentionItem, SectionState } from './types';

const RANK: Record<SectionAttentionItem['severity'], number> = { danger: 0, warning: 1, accent: 2 };

/** Most urgent first; items of equal severity keep their section order. */
export function bySeverity<T extends SectionAttentionItem>(items: T[]): T[] {
  return [...items].sort((a, b) => RANK[a.severity] - RANK[b.severity]);
}

/** A section's state with its summary badge taken from its attention items. */
export function withAttention(state: SectionState, attention: SectionAttentionItem[]): SectionState {
  if (!attention.length || !state.summary) return { ...state, attention };
  const tone = attention.some((item) => item.severity === 'danger') ? 'danger' : 'warning';
  return { ...state, attention, summary: { ...state.summary, count: attention.length, tone } };
}
