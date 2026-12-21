import { useEffect, useRef } from 'react';
import { useOptionalFlowEditSession } from './flowEditSessionContext';
import { FlowTestCardContent } from './FlowTestCardContent';
import { testPhase } from './testPhase';
import { useNow } from './useNow';

/** Where focus goes once a stopped test's card is gone: the button that starts a test, above the canvas. */
const TEST_START_SELECTOR = '[data-cy="flow-test-start"]';

/**
 * Above the canvas while this page tests it: what the test waits for, and how it ended. The card changes inside one
 * status region that stays, so screen readers announce each change.
 */
export function FlowTestCard() {
  const session = useOptionalFlowEditSession();
  const regionRef = useRef<HTMLDivElement>(null);
  // Set when the user stops or repeats the test: the button pressed goes away with the card it was on.
  const focusAfterChange = useRef(false);
  const test = session?.test ?? null;
  const now = useNow(test !== null && !test.finishedAt);
  const phase = test ? testPhase(test, now) : null;
  const shownCard = phase === 'running' || phase === 'waiting' ? 'active' : phase;
  useEffect(() => {
    if (!focusAfterChange.current) return;
    focusAfterChange.current = false;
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
            focusAfterChange.current = true;
          }}
        />
      ) : null}
    </div>
  );
}
