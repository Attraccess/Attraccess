import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { ProjectChangeMode, ResourceUsage } from '@attraccess/react-query-client';
import { ProjectChangeModeField } from './ProjectChangeModeField';

vi.mock('@attraccess/react-query-client', () => ({
  ProjectChangeMode: { WHOLE_SESSION: 'whole-session', SPLIT: 'split' },
  ProjectSwitchCharging: { NEW_SESSION: 'new-session' },
  useGetResourceBillingConfiguration: () => ({ data: undefined }),
}));

const NOW = new Date(2026, 10, 28, 20, 0);

const mount = (startTime: Date, previousUsageId: number | null = 21) =>
  render(
    <ProjectChangeModeField
      resourceId={11}
      usage={{ id: 22, previousUsageId, startTime: startTime.toISOString(), project: null } as unknown as ResourceUsage}
      value={ProjectChangeMode.WHOLE_SESSION}
      onChange={vi.fn()}
      isDisabled={false}
    />,
  );

describe('what moving the whole session of a continuation covers', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  // The running record starts at the last split. A later whole move changes the project too, but not that time.
  it.each([
    ['en', new Date(2026, 10, 28, 18, 37), /since the last split at 06:37\sPM, and from now on/],
    ['en', new Date(2026, 10, 27, 18, 37), /since the last split on 11\/27\/2026 at 06:37\sPM, and from now on/],
    ['de', new Date(2026, 10, 28, 18, 37), /seit der letzten Aufteilung um 18:37 und alles ab jetzt/],
    ['de', new Date(2026, 10, 27, 18, 37), /seit der letzten Aufteilung am 27\.11\.2026 um 18:37 und alles ab jetzt/],
  ] as const)('names the last split in %s (started %s)', (language, startTime, expected) => {
    useTranslationState.setState({ language });
    mount(startTime);

    expect(screen.getByText(expected)).toBeInTheDocument();
  });

  it('names no time for a session that was never split', () => {
    useTranslationState.setState({ language: 'en' });
    mount(new Date(2026, 10, 27, 18, 37), null);

    expect(screen.getByText(/Everything used in this session so far/)).toBeInTheDocument();
    expect(screen.queryByText(/last split/)).not.toBeInTheDocument();
  });
});
