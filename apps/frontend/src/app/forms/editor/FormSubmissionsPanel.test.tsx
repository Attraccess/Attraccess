import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { FormFieldType } from '@attraccess/react-query-client';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { FormSubmissionsPanel } from './FormSubmissionsPanel';

const submissions = vi.hoisted(() => vi.fn());
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useFormsListSubmissions: submissions,
}));
vi.mock('../images/useAuthenticatedImageUrl', () => ({
  useAuthenticatedImageUrl: () => ({ src: 'blob:image', isLoading: false, isError: false }),
}));

afterEach(cleanup);
const A = '3f2b6c1e-8a4d-4b7e-9c11-2d5e7f8a9b01';
const B = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

it('opens a row in the drawer with its answers, photos as thumbnails, never as the stored id list', async () => {
  submissions.mockReturnValue({
    isLoading: false,
    isError: false,
    data: {
      total: 1,
      data: [
        {
          id: 5,
          createdAt: new Date().toISOString(),
          action: 'start',
          user: null,
          resource: { id: 1, name: 'Laser' },
          data: {
            '1': {
              value: 'Scratch on the lid',
              fieldDefinition: { name: 'Note', position: 0, type: FormFieldType.TEXT },
            },
            '2': {
              value: JSON.stringify([A, B]),
              fieldDefinition: { name: 'Damage', position: 1, type: FormFieldType.IMAGE },
            },
          },
        },
      ],
    },
  });
  const { container } = render(
    <MemoryRouter>
      <FormSubmissionsPanel formId={1} resources={[]} />
    </MemoryRouter>,
  );

  expect(screen.queryByText('Scratch on the lid')).toBeNull();
  await userEvent.click(container.querySelector('[data-cy="form-submission-row-5"]') as Element);

  expect(document.querySelector('[data-cy="form-submission-drawer"]')).toBeTruthy();
  expect(screen.getByText('Scratch on the lid')).toBeTruthy();
  expect(screen.getAllByRole('img')).toHaveLength(2);
  expect(document.body.textContent).not.toContain(A);
  expect(document.body.textContent).not.toContain('["');
  expect(within(drawerOf()).getByRole('button', { name: 'Previous' })).toBeDisabled();
  expect(within(drawerOf()).getByRole('button', { name: 'Next' })).toBeDisabled();
});

function Location() {
  const location = useLocation();
  return <output data-testid="location">{decodeURIComponent(location.search)}</output>;
}

it('filters by the resource in the linked resourceId param and drops it with the page when cleared', async () => {
  submissions.mockReturnValue({ isLoading: false, isError: false, data: { total: 0, data: [] } });
  render(
    <MemoryRouter initialEntries={['/forms/1?tab=submissions&resourceId=7&submissions.page=2']}>
      <FormSubmissionsPanel formId={1} resources={[{ id: 3, name: 'Laser' }]} />
      <Location />
    </MemoryRouter>,
  );
  expect(submissions).toHaveBeenCalledWith(
    expect.objectContaining({ query: expect.objectContaining({ page: 2, resourceId: 7 }) }),
    undefined,
    expect.anything(),
  );
  // A resource the form no longer reaches stays selectable by its id.
  const filter = screen.getByRole('button', { name: /Resource$/ });
  expect(filter).toHaveTextContent('#7');

  await userEvent.click(filter);
  await userEvent.click(await screen.findByRole('option', { name: 'All resources' }));
  expect(screen.getByTestId('location')).toHaveTextContent(/^\?tab=submissions$/);
  expect(submissions.mock.lastCall?.[0].query).not.toHaveProperty('resourceId');
});

const drawerOf = () => document.querySelector('[data-cy="form-submission-drawer"]') as HTMLElement;
const closeButton = () => document.querySelector('[data-cy="form-submission-close"]') as HTMLElement;
const rowOf = (id: number) => document.querySelector(`[data-cy="form-submission-row-${id}"]`) as HTMLElement;

function submission(id: number, answers: Record<string, unknown> = {}) {
  return {
    id,
    createdAt: new Date(2030, 0, 1, 10, id).toISOString(),
    action: 'end',
    user: null,
    resource: { id: 1, name: 'Laser' },
    data: answers,
  };
}

const TOTAL = 22;
/** 22 submissions at 20 per page, newest (highest id) first. */
function pagedSubmissions() {
  submissions.mockImplementation((options: { query: { page: number } }) => {
    const all = Array.from({ length: TOTAL }, (_, i) =>
      submission(TOTAL - i, {
        '1': { value: `v${TOTAL - i}`, fieldDefinition: { name: 'Note', position: 0, type: FormFieldType.TEXT } },
      }),
    );
    const start = (options.query.page - 1) * 20;
    return {
      isLoading: false,
      isError: false,
      isPlaceholderData: false,
      data: { total: TOTAL, data: all.slice(start, start + 20) },
    };
  });
}

it('steps through the rows and carries on across the page boundary in both directions', async () => {
  pagedSubmissions();
  render(
    <MemoryRouter initialEntries={['/forms/1?tab=submissions']}>
      <FormSubmissionsPanel formId={1} resources={[]} />
      <Location />
    </MemoryRouter>,
  );
  const drawer = () => document.querySelector('[data-cy="form-submission-drawer"]') as HTMLElement;
  const previous = () => within(drawer()).getByRole('button', { name: 'Previous' });
  const next = () => within(drawer()).getByRole('button', { name: 'Next' });
  await userEvent.click(document.querySelector('[data-cy="form-submission-row-4"]') as Element);
  expect(within(drawer()).getByText('v4')).toBeTruthy();
  await userEvent.click(next());
  expect(within(drawer()).getByText('v3')).toBeTruthy();
  // The last row of page 1: Next moves the table to page 2 and opens its first submission.
  await userEvent.click(next());
  await waitFor(() => expect(within(drawer()).getByText('v2')).toBeTruthy());
  expect(screen.getByTestId('location')).toHaveTextContent('submissions.page=2');
  await userEvent.click(next());
  await waitFor(() => expect(within(drawer()).getByText('v1')).toBeTruthy());
  // The very last submission has no next one.
  expect(next()).toBeDisabled();
  await userEvent.click(previous());
  await userEvent.click(previous());
  await waitFor(() => expect(within(drawer()).getByText('v3')).toBeTruthy());
  expect(screen.getByTestId('location')).not.toHaveTextContent('submissions.page=2');
});

it('disables Previous on the very first submission and closes with Close, keeping the page', async () => {
  pagedSubmissions();
  render(
    <MemoryRouter initialEntries={['/forms/1?tab=submissions']}>
      <FormSubmissionsPanel formId={1} resources={[]} />
    </MemoryRouter>,
  );
  await userEvent.click(document.querySelector('[data-cy="form-submission-row-22"]') as Element);
  expect(within(drawerOf()).getByRole('button', { name: 'Previous' })).toBeDisabled();
  expect(within(drawerOf()).getByRole('button', { name: 'Next' })).toBeEnabled();
  await userEvent.click(closeButton());
  await waitFor(() => expect(document.querySelector('[data-cy="form-submission-drawer"]')).toBeNull());
});

it('shows the no-answers text, an empty value as a dash and the answers in field order', async () => {
  submissions.mockReturnValue({
    isLoading: false,
    isError: false,
    data: {
      total: 2,
      data: [
        submission(2, {
          b: { value: '', fieldDefinition: { name: 'Second', position: 1, type: FormFieldType.TEXT } },
          a: { value: 'x', fieldDefinition: { name: 'First', position: 0, type: FormFieldType.TEXT } },
        }),
        submission(1),
      ],
    },
  });
  render(
    <MemoryRouter>
      <FormSubmissionsPanel formId={1} resources={[]} />
    </MemoryRouter>,
  );
  await userEvent.click(document.querySelector('[data-cy="form-submission-row-2"]') as Element);
  const labels = Array.from(document.querySelectorAll('[data-cy="form-submission-drawer"] dt')).map(
    (n) => n.textContent,
  );
  expect(labels.slice(-2)).toEqual(['First', 'Second']);
  expect(
    within(document.querySelector('[data-cy="form-submission-drawer"]') as HTMLElement).getByText('–'),
  ).toBeTruthy();
  await userEvent.click(within(drawerOf()).getByRole('button', { name: 'Next' }));
  expect(await screen.findByText('No answers')).toBeTruthy();
});

it('opens the drawer from a click on the user name, which has no popover of its own', async () => {
  submissions.mockReturnValue({
    isLoading: false,
    isError: false,
    data: { total: 1, data: [{ ...submission(1), user: { id: 7, username: 'maker' } }] },
  });
  render(
    <MemoryRouter>
      <FormSubmissionsPanel formId={1} resources={[]} />
    </MemoryRouter>,
  );
  await userEvent.click(screen.getByText('maker'));
  expect(drawerOf()).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Start direct message' })).toBeNull();
});

it('keeps the step buttons inert and the open submission shown while the next page loads', async () => {
  submissions.mockImplementation((options: { query: { page: number } }) => {
    if (options.query.page === 2) return { isLoading: true, isError: false, isPlaceholderData: false, data: undefined };
    return {
      isLoading: false,
      isError: false,
      isPlaceholderData: false,
      data: { total: TOTAL, data: Array.from({ length: 20 }, (_, i) => submission(TOTAL - i)) },
    };
  });
  render(
    <MemoryRouter initialEntries={['/forms/1?tab=submissions']}>
      <FormSubmissionsPanel formId={1} resources={[]} />
      <Location />
    </MemoryRouter>,
  );
  await userEvent.click(document.querySelector('[data-cy="form-submission-row-3"]') as Element);
  const next = () => within(drawerOf()).getByRole('button', { name: 'Next' });
  await userEvent.click(next());
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('submissions.page=2'));
  // Next shows the wait and keeps focus; neither button steps again or asks for another page.
  expect(next()).toHaveAttribute('data-pending', 'true');
  expect(next()).not.toBeDisabled();
  const previous = within(drawerOf()).getByRole('button', { name: 'Previous' });
  expect(previous).toBeDisabled();
  await userEvent.click(next());
  await userEvent.click(previous);
  // No further page was asked for.
  expect(submissions.mock.lastCall?.[0].query.page).toBe(2);
  expect(screen.getByTestId('location')).toHaveTextContent('submissions.page=2');
});

/** Page 1 of 22 notes; page 2 as `page2` says, else its real rows. */
function pagedNotes(page2: () => object | undefined) {
  const all = Array.from({ length: TOTAL }, (_, i) =>
    submission(TOTAL - i, {
      '1': { value: `v${TOTAL - i}`, fieldDefinition: { name: 'Note', position: 0, type: FormFieldType.TEXT } },
    }),
  );
  const pageOf = (page: number) => ({
    isLoading: false,
    isError: false,
    isPlaceholderData: false,
    data: { total: TOTAL, data: all.slice((page - 1) * 20, page * 20) },
  });
  submissions.mockImplementation((options: { query: { page: number } }) =>
    options.query.page === 2 ? (page2() ?? pageOf(2)) : pageOf(options.query.page),
  );
  return pageOf;
}

const panel = () => (
  <MemoryRouter initialEntries={['/forms/1?tab=submissions']}>
    <FormSubmissionsPanel formId={1} resources={[]} />
    <Location />
  </MemoryRouter>
);

it('waits behind the rows of the page left while the next page loads, then opens its first row', async () => {
  let ready = false;
  const pageOf = pagedNotes(() => (ready ? undefined : { ...pageOf(1), isPlaceholderData: true }));
  const { rerender } = render(panel());
  await userEvent.click(rowOf(3));
  await userEvent.click(within(drawerOf()).getByRole('button', { name: 'Next' }));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('submissions.page=2'));
  // The placeholder rows are page 1's: neither its first row nor any other is opened from them.
  expect(within(drawerOf()).getByText('v3')).toBeTruthy();
  ready = true;
  rerender(panel());
  await waitFor(() => expect(within(drawerOf()).getByText('v2')).toBeTruthy());
});

it('gives the step up when the next page fails to load, keeping the submission and a way out', async () => {
  const failed = { isLoading: false, isError: true, isPlaceholderData: false, data: undefined, error: new Error('x') };
  pagedNotes(() => failed);
  render(panel());
  await userEvent.click(rowOf(3));
  const next = () => within(drawerOf()).getByRole('button', { name: 'Next' });
  await userEvent.click(next());
  await waitFor(() => expect(next()).not.toHaveAttribute('data-pending'));
  expect(within(drawerOf()).getByText('v3')).toBeTruthy();
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(drawerOf()).toBeNull());
});

it('closes on Esc and returns focus to the row of the submission shown, also on another page', async () => {
  pagedNotes(() => undefined);
  render(panel());
  await userEvent.click(rowOf(5));
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(drawerOf()).toBeNull());
  await waitFor(() => expect(rowOf(5)).toHaveFocus());

  await userEvent.click(rowOf(3));
  await userEvent.click(within(drawerOf()).getByRole('button', { name: 'Next' }));
  await waitFor(() => expect(within(drawerOf()).getByText('v2')).toBeTruthy());
  // The row that opened the drawer is gone with page 1: focus goes to the row now shown.
  await userEvent.click(closeButton());
  await waitFor(() => expect(drawerOf()).toBeNull());
  await waitFor(() => expect(rowOf(2)).toHaveFocus());
  expect(screen.getByTestId('location')).toHaveTextContent('submissions.page=2');
});

/** Browser history from the test: back, and a jump to page 2 as the pager makes it. */
function History() {
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => navigate(-1)}>
        history back
      </button>
      <button type="button" onClick={() => navigate('/forms/1?tab=submissions&submissions.page=2')}>
        go to page 2
      </button>
    </>
  );
}

const panelWithHistory = () => (
  <MemoryRouter initialEntries={['/forms/1?tab=submissions']}>
    <FormSubmissionsPanel formId={1} resources={[]} />
    <Location />
    <History />
  </MemoryRouter>
);

it('gives a waiting step up when history goes back, keeping the submission open and the steps usable', async () => {
  const pageOf = pagedNotes(() => ({ ...pageOf(1), isPlaceholderData: true }));
  render(panelWithHistory());
  await userEvent.click(rowOf(3));
  const next = () => within(drawerOf()).getByRole('button', { name: 'Next' });
  await userEvent.click(next());
  await waitFor(() => expect(next()).toHaveAttribute('data-pending', 'true'));
  // The drawer is modal: go back as the browser's Back button would, from outside it.
  fireEvent.click(screen.getByRole('button', { name: 'history back', hidden: true }));
  await waitFor(() => expect(next()).not.toHaveAttribute('data-pending'));
  expect(screen.getByTestId('location')).not.toHaveTextContent('submissions.page=2');
  expect(within(drawerOf()).getByText('v3')).toBeTruthy();
  expect(next()).toBeEnabled();
});

it('opens no row of the page left while the next page loads', async () => {
  const pageOf = pagedNotes(() => ({ ...pageOf(1), isPlaceholderData: true }));
  render(panelWithHistory());
  await userEvent.click(screen.getByRole('button', { name: 'go to page 2' }));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('submissions.page=2'));
  // Page 1's rows stand in for page 2 while it loads: a click on one opens nothing.
  await userEvent.click(rowOf(3));
  expect(drawerOf()).toBeNull();
});

it('closes a photo opened from the drawer first on Esc, then the drawer', async () => {
  submissions.mockReturnValue({
    isLoading: false,
    isError: false,
    data: {
      total: 1,
      data: [
        submission(5, {
          '2': {
            value: JSON.stringify([A]),
            fieldDefinition: { name: 'Damage', position: 0, type: FormFieldType.IMAGE },
          },
        }),
      ],
    },
  });
  render(panel());
  await userEvent.click(rowOf(5));
  await userEvent.click(within(drawerOf()).getByRole('button', { name: /Damage/ }));
  const dialogs = () => screen.queryAllByRole('dialog');
  await waitFor(() => expect(dialogs()).toHaveLength(2));
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(dialogs()).toHaveLength(1));
  expect(drawerOf()).toBeTruthy();
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(drawerOf()).toBeNull());
});
