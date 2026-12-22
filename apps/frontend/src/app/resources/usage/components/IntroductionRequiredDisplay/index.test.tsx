import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IntroductionRequiredDisplay } from '.';
import { OverviewSectionsContext, OverviewSectionsValue } from '../../../details/overview/model/sectionsContext';

const state = vi.hoisted(() => ({
  people: [] as Array<{ userId: number; username: string; displayName: string; role: string }>,
  resource: {} as Record<string, unknown>,
  navigate: vi.fn(),
  mutate: vi.fn(),
  onSuccess: undefined as undefined | ((result: { conversationId: number }) => void),
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => state.navigate }));
vi.mock('../../../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 1 }, hasPermission: () => true }) }));
vi.mock('../../../../../components/toastProvider', () => ({ useToastMessage: () => ({ error: vi.fn() }) }));
vi.mock('../../../../../components/ResourceIntroducersList', () => ({ ResourceIntroducersList: () => null }));
vi.mock('@attraccess/react-query-client', () => ({
  ResourceIntroducerType: { INTRODUCER: 'introducer', MAINTAINER: 'maintainer' },
  useResourceIntroducersGetNames: () => ({ data: state.people }),
  useGetOneResourceById: () => ({ data: state.resource }),
  useMessagingRequestIntroduction: (_key: unknown, options: { onSuccess: typeof state.onSuccess }) => {
    state.onSuccess = options.onSuccess;
    return { mutate: state.mutate, isPending: false };
  },
}));

const person = (userId: number, displayName: string, role = 'introducer') => ({
  userId,
  username: displayName.toLowerCase(),
  displayName,
  role,
});

beforeEach(() => {
  vi.clearAllMocks();
  state.people = [person(2, 'Alex')];
  state.resource = { name: 'Laser' };
});
afterEach(cleanup);

describe('IntroductionRequiredDisplay', () => {
  it('asks the only introducer by name and opens the conversation', () => {
    state.people = [person(2, 'Alex'), person(3, 'Mara', 'maintainer')];
    render(<IntroductionRequiredDisplay resourceId={7} />);

    expect(screen.getByText('You need an introduction first')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ask Alex' }));
    expect(state.mutate).toHaveBeenCalledWith({ path: { resourceId: 7 } });

    state.onSuccess?.({ conversationId: 12 });
    expect(state.navigate).toHaveBeenCalledWith('/messages?conversation=12&resourceRef=7', {
      state: { draft: 'Hi, I would like an introduction for Laser. When would you have time?' },
    });
  });

  it('asks several introducers together', () => {
    state.people = [person(2, 'Alex'), person(3, 'Mara')];
    render(<IntroductionRequiredDisplay resourceId={7} />);

    expect(screen.getByRole('button', { name: 'Ask the introducers' })).toBeInTheDocument();
  });

  it('offers nothing to ask without an introducer, and no rules without documentation', () => {
    state.people = [];
    render(<IntroductionRequiredDisplay resourceId={7} />);

    expect(screen.queryByRole('button')).toBeNull();
  });

  it('opens the documentation drawer on the resource page', () => {
    state.resource = { name: 'Laser', documentationType: 'markdown', documentationMarkdown: '# Rules' };
    const openSection = vi.fn();
    render(
      <OverviewSectionsContext.Provider value={{ openSection } as unknown as OverviewSectionsValue}>
        <IntroductionRequiredDisplay resourceId={7} />
      </OverviewSectionsContext.Provider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Read the safety rules first' }));
    expect(openSection).toHaveBeenCalledWith('docs');
  });

  it('opens the documentation page where there is no drawer', () => {
    state.resource = { documentationType: 'url', documentationUrl: 'https://example.org' };
    render(<IntroductionRequiredDisplay resourceId={7} />);

    fireEvent.click(screen.getByRole('button', { name: 'Read the safety rules first' }));
    expect(state.navigate).toHaveBeenCalledWith('/resources/7/documentation');
  });
});
