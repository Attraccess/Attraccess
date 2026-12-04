import { screen, within } from '@testing-library/react';

/** The buttons that act, without the glossary "?" buttons, which only open help and are shown to every reader. */
export const actionButtons = (scope?: HTMLElement) =>
  (scope ? within(scope) : screen)
    .queryAllByRole('button')
    .filter((button) => !button.getAttribute('data-cy')?.startsWith('matter-term-'));
