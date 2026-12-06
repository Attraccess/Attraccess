import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { FormFieldType } from '@attraccess/react-query-client';
import { MemoryRouter, useLocation } from 'react-router-dom';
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

it('shows an image answer as thumbnails next to the other answers, never as the stored id list', () => {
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

  fireEvent.click(container.querySelector('[data-cy="form-submission-toggle-5"]') as Element);

  expect(screen.getByText('Scratch on the lid')).toBeTruthy();
  expect(screen.getAllByRole('img')).toHaveLength(2);
  expect(container.textContent).not.toContain(A);
  expect(container.textContent).not.toContain('["');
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
