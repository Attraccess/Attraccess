import { useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { simpleFlowCardOfNode, type SimpleFlowDevice, type SimpleFlowGraph } from '@attraccess/application-models';
import { useMotionLevel } from '@attraccess/plugins-frontend-ui';
import { LOCATED_MS, markLocated } from '../markLocated';
import { useMissingNodeNotice } from '../useMissingNodeNotice';

interface LocatableRow {
  rowId: string;
  device: SimpleFlowDevice;
}

/** The row whose card shows a node of the graph: its device and part, or the device's first card for a health node. */
function rowOfNode<T extends LocatableRow>(graph: SimpleFlowGraph, nodeId: string, rows: readonly T[]): T | undefined {
  const card = simpleFlowCardOfNode(graph, nodeId);
  if (!card) return undefined;
  return rows.find(
    ({ device }) =>
      device.provider === card.provider &&
      device.deviceId === card.deviceId &&
      (card.part === null || device.part === card.part),
  );
}

/**
 * Scrolls a card into view and rings it for a while. The cards above it may still be loading and grow, so it stays
 * centred until the ring goes, unless the user scrolls first. Returns what stops all of it early.
 */
function locate(element: HTMLElement, behavior: ScrollBehavior): () => void {
  const unmark = markLocated(element);
  const scroll = () => element.scrollIntoView?.({ behavior, block: 'center' });
  scroll();
  let first = true;
  const observer = new ResizeObserver(() => {
    if (first) first = false;
    else scroll();
  });
  if (element.parentElement) observer.observe(element.parentElement);
  const events = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;
  const stop = () => {
    observer.disconnect();
    for (const event of events) window.removeEventListener(event, stop);
  };
  for (const event of events) window.addEventListener(event, stop, { passive: true });
  const timer = setTimeout(stop, LOCATED_MS);
  return () => {
    clearTimeout(timer);
    stop();
    unmark();
  };
}

/**
 * SimpleFlowWizard: a link from a device page (?node=) leads to the card of its node, scrolled to and ringed for a
 * while. Only view state: nothing of the form changes. Returns the ref of each row's card.
 */
export function useLocatedCard(
  graph: SimpleFlowGraph | undefined,
  rows: readonly LocatableRow[] | null,
): (rowId: string) => (element: HTMLElement | null) => void {
  const nodeId = useSearchParams()[0].get('node');
  const tellMissing = useMissingNodeNotice();
  const { level } = useMotionLevel();
  const cards = useRef(new Map<string, HTMLElement>());
  const locatedNode = useRef<string | null>(null);
  const unlocate = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!nodeId) {
      locatedNode.current = null;
      return;
    }
    if (!rows || !graph || locatedNode.current === nodeId) return;
    locatedNode.current = nodeId;
    unlocate.current?.();
    unlocate.current = null;
    const row = rowOfNode(graph, nodeId, rows);
    if (!row) {
      tellMissing(nodeId);
      return;
    }
    const element = cards.current.get(row.rowId);
    if (element) unlocate.current = locate(element, level === 'off' ? 'auto' : 'smooth');
  }, [nodeId, rows, graph, level, tellMissing]);
  useEffect(() => () => unlocate.current?.(), []);
  return useCallback(
    (rowId: string) => (element: HTMLElement | null) => {
      if (element) cards.current.set(rowId, element);
      else cards.current.delete(rowId);
    },
    [],
  );
}
