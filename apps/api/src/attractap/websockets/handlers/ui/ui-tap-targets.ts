import type { ReaderUiButtonNode, ReaderUiTabs, ReaderUiWireNode } from '@attraccess/plugins-backend-sdk';

/** Something on the reader that can be tapped, and the values it can send. Taps on anything else are refused. */
export type UiTapTarget =
  | { kind: 'button'; id: string; value?: number }
  | { kind: 'days'; id: string; days: string }
  | { kind: 'minutes'; id: string; span: number };

/** Everything that can be tapped in validated wire trees. */
export function tapTargets(trees: (ReaderUiWireNode | ReaderUiButtonNode)[]): UiTapTarget[] {
  return trees.flatMap((node): UiTapTarget[] => {
    switch (node.t) {
      case 'col':
      case 'row':
        return tapTargets(node.c ?? []);
      case 'button':
        return node.disabled ? [] : [{ kind: 'button', id: node.id, value: node.value }];
      case 'calendar':
        return [{ kind: 'days', id: node.id, days: node.days }];
      case 'timeline':
        return [{ kind: 'minutes', id: node.id, span: node.spanMinutes }];
      case 'canvas':
        return node.s.flatMap(({ i: id, v: value, d }) => (id && !d ? [{ kind: 'button' as const, id, value }] : []));
      default:
        return [];
    }
  });
}

/** What can be tapped around the body of a screen with tabs. */
export const frameTargets = ({ tabs = [], headerButton }: Partial<ReaderUiTabs>): UiTapTarget[] =>
  [...tabs, ...(headerButton ? [headerButton] : [])].map(({ id }) => ({ kind: 'button', id }));

export function allowsTap(targets: UiTapTarget[], id: string, value: number | undefined): boolean {
  return targets.some((target) => {
    if (target.id !== id) return false;
    if (target.kind === 'button') return target.value === value;
    if (value === undefined) return false;
    if (target.kind === 'days') return (target.days[value - 1] ?? '-') !== '-';
    return value >= 0 && value <= target.span;
  });
}
