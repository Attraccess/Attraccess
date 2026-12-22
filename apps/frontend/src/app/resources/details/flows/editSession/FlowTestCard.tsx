import { useEffect, useRef } from 'react';
import { useOptionalFlowEditSession } from './flowEditSessionContext';
import { FlowTestCardContent } from './FlowTestCardContent';
import { isTestActive, testPhase } from './testPhase';
import { useNow } from './useNow';

/** Where focus goes once a stopped test's card is gone: the button that starts a test, above the canvas. */
const TEST_START_SELECTOR = '[data-cy="flow-test-start"]';
/** How soon after a press the card must change for focus to follow it. */
const FOCUS_FOLLOWS_PRESS_MS = 5_000;

/**
 * Above the canvas while this page tests it: what the test waits for, and how it ended. The card changes inside one
 * status region that stays, so screen readers announce each change.
 */
export function FlowTestCard() {
  const session = useOptionalFlowEditSession();
  const regionRef = useRef<HTMLDivElement>(null);
  // When the user stopped or repeated the test: the button pressed goes away with the card it was on. A change long
  // after that (the request failed, the test ended later) leaves focus where it is.
  const pressedAt = useRef<number | null>(null);
  const test = session?.test ?? null;
  // Only a test that still waits or runs changes by the clock.
  const now = useNow(test !== null && isTestActive(test, Date.now()));
  const phase = test ? testPhase(test, now) : null;
  const shownCard = phase === 'running' || phase === 'waiting' ? 'active' : phase;
  useEffect(() => {
    const pressed = pressedAt.current;
    pressedAt.current = null;
    if (pressed === null || Date.now() - pressed > FOCUS_FOLLOWS_PRESS_MS) return;
    const target =
      regionRef.current?.querySelector<HTMLElement>('button') ??
      document.querySelector<HTMLElement>(TEST_START_SELECTOR) ??
      regionRef.current;
    target?.focus();
  }, [shownCard]);

  if (!session) return null;
  return (
    <div
      ref={regionRef}
      role="status"
      aria-live="polite"
      tabIndex={-1}
      className="outline-none"
      data-cy="flow-test-status"
    >
      {test && phase ? (
        <FlowTestCardContent
          phase={phase}
          now={now}
          onButtonPressed={() => {
            pressedAt.current = Date.now();
          }}
        />
      ) : null}
    </div>
  );
}
