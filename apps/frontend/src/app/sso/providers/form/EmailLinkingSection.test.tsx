import '@testing-library/jest-dom/vitest';
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SsoEmailLinking } from '@attraccess/react-query-client';
import { EmailLinkingSection } from './EmailLinkingSection';

const { OFF, UNLINKED, RELINK } = SsoEmailLinking;
const LINK = 'sso-provider-form-oidc-email-linking-toggle';
const MOVE = 'sso-provider-form-oidc-email-relinking-toggle';
const REQUIREMENTS = 'sso-provider-form-oidc-email-linking-requirements';

const byCy = (cy: string) => document.querySelector(`[data-cy="${cy}"]`);

// Only Switch.Content is interactive under HeroUI 3.2 (ATT-729), so click the track inside it.
const toggle = (cy: string) => fireEvent.click(byCy(cy)?.querySelector('[data-slot="switch-control"]') as HTMLElement);

describe('EmailLinkingSection', () => {
  it.each([OFF, undefined])('is off for %s and offers nothing else', (value) => {
    render(<EmailLinkingSection value={value} onChange={vi.fn()} />);

    expect(byCy(MOVE)).toBeNull();
    expect(byCy(REQUIREMENTS)).toBeNull();
  });

  it.each([
    [LINK, OFF, UNLINKED],
    [LINK, UNLINKED, OFF],
    [LINK, RELINK, OFF],
    [MOVE, UNLINKED, RELINK],
    [MOVE, RELINK, UNLINKED],
  ])('%s turns %s into %s', (cy, before, after) => {
    const onChange = vi.fn();
    render(<EmailLinkingSection value={before} onChange={onChange} />);

    toggle(cy);

    expect(onChange).toHaveBeenCalledExactlyOnceWith(after);
  });

  it('shows what to check while it is on', () => {
    render(<EmailLinkingSection value={UNLINKED} onChange={vi.fn()} />);

    expect(byCy(REQUIREMENTS)).toHaveTextContent('email_verified=true');
  });
});
