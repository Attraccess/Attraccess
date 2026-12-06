import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError, type Resource } from '@attraccess/react-query-client';
import { LicenseRefusalCode } from '@attraccess/application-models';
import { isLicenseRefusal } from '../../utils/apiError';
import { CreateResourceDrawer } from './createResourceDrawer';

const state = vi.hoisted(() => ({
  create: vi.fn(),
  navigate: vi.fn(),
  invalidate: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  licenseRefusal: vi.fn(),
  useful: vi.fn(),
  createOptions: {} as { onSuccess: (resource: Resource) => void; onError: (error: Error) => void },
}));

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({
      t: (key: string, values?: { message?: string }) => (values?.message ? `${key}: ${values.message}` : key),
    }),
  }))()),
  ...(await (() => ({
    StandardDrawer: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) =>
      isOpen ? <div>{children}</div> : null,
  }))()),
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => state.navigate }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('../../components/DonationPrompt/usefulAction', () => ({ recordUsefulAction: state.useful }));
vi.mock('../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error, licenseRefusal: state.licenseRefusal }),
}));

vi.mock('../../components/splitActionButton', () => ({
  SplitActionButton: ({
    label,
    onPress,
    options,
  }: {
    label: string;
    onPress: () => void;
    options: { label: string; onPress: () => void }[];
  }) => (
    <>
      <button onClick={onPress}>{label}</button>
      <button onClick={options[0].onPress}>{options[0].label}</button>
    </>
  ),
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useGetAllResourcesKey: 'resources',
  useCreateOneResource: (_mutationKey: unknown, options: typeof state.createOptions) => {
    state.createOptions = options;
    return { mutate: state.create, isPending: false };
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  state.licenseRefusal.mockImplementation(isLicenseRefusal);
  if (!Element.prototype.getAnimations)
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [] });
});
afterEach(() => cleanup());

function openDrawer() {
  render(<CreateResourceDrawer isOpen onOpenChange={state.navigate} />);
}

it('creates another resource with only name and type, then resets the open form', () => {
  openDrawer();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Laser' } });
  fireEvent.click(screen.getByRole('radio', { name: 'door' }));
  fireEvent.click(screen.getByRole('button', { name: 'createAnother' }));
  expect(state.create).toHaveBeenCalledWith({ body: { name: 'Laser', type: 'door' } });

  act(() => state.createOptions.onSuccess({ id: 4, name: 'Laser' } as Resource));
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(screen.getByRole('radio', { name: 'machine' })).toHaveAttribute('aria-checked', 'true');
  expect(state.navigate).not.toHaveBeenCalled();
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['resources'] });
});

it('opens the created resource from the default action and keeps invalid names in the drawer', () => {
  openDrawer();
  fireEvent.click(screen.getByRole('button', { name: 'createAndOpen' }));
  expect(state.create).not.toHaveBeenCalled();
  expect(screen.getByText('nameRequired')).toBeInTheDocument();

  fireEvent.change(screen.getByRole('textbox'), { target: { value: '  Saw  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'createAndOpen' }));
  expect(state.create).toHaveBeenCalledWith({ body: { name: 'Saw', type: 'machine' } });
  act(() => state.createOptions.onSuccess({ id: 5, name: 'Saw' } as Resource));
  expect(state.navigate).toHaveBeenCalledWith(false);
  expect(state.navigate).toHaveBeenCalledWith('/resources/5');
});

function apiError(status: number, body: unknown): ApiError {
  return new ApiError(
    { method: 'POST', url: '/api/resources' },
    { body, ok: false, status, statusText: '', url: '/api/resources' },
    status === 403 ? 'Forbidden' : 'Bad Request',
  );
}

function failCreate(error: Error) {
  openDrawer();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Door' } });
  fireEvent.click(screen.getByRole('button', { name: 'createAndOpen' }));
  act(() => state.createOptions.onError(error));
}

it('shows the license message, not "Forbidden" or "try again", when the license refuses the resource', () => {
  const error = apiError(403, {
    statusCode: 403,
    error: 'Forbidden',
    code: LicenseRefusalCode.KeyNotConfigured,
    message: LicenseRefusalCode.KeyNotConfigured,
    description: 'No license key is set up.',
  });
  failCreate(error);
  expect(state.licenseRefusal).toHaveBeenCalledWith(error);
  expect(state.licenseRefusal).toHaveReturnedWith(true);
  expect(state.error).not.toHaveBeenCalled();
});

it('shows a permission message for a 403 without a license code', () => {
  failCreate(apiError(403, { statusCode: 403, error: 'Forbidden', message: 'Forbidden resource' }));
  expect(state.error).toHaveBeenCalledWith({ title: 'errorTitle', description: 'permissionDescription' });
});

it('shows the server message for other failures', () => {
  failCreate(apiError(400, { statusCode: 400, message: 'Name is too long' }));
  expect(state.error).toHaveBeenCalledWith({ title: 'errorTitle', description: 'errorDescription: Name is too long' });
});
