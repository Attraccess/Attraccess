import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDeletePasswordPolicyOverride, useUpsertPasswordPolicyOverride } from '@attraccess/react-query-client';
import { RoleOverridesModal } from './RoleOverridesModal';

vi.mock('@attraccess/react-query-client', () => ({
  PasswordPolicyRole: { ADMIN: 'admin' },
  UseListPasswordPolicyOverridesKeyFn: () => ['overrides'],
  useUpsertPasswordPolicyOverride: vi.fn(() => ({ mutate: upsert, isPending: false })),
  useDeletePasswordPolicyOverride: vi.fn(() => ({ mutate: remove, isPending: false })),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({ t: (key: string) => key }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: refetchList, setQueryData: setList }),
}));
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: toastError }),
}));

const { upsert, remove, setList, refetchList, toastError } = vi.hoisted(() => ({
  toastError: vi.fn(),
  upsert: vi.fn(),
  remove: vi.fn(),
  setList: vi.fn(),
  refetchList: vi.fn(),
}));

const GLOBAL_POLICY = {
  minLength: 12,
  maxLength: 64,
  minZxcvbnScore: 3,
  historySize: 5,
  allowAllUnicode: true,
  requireUppercase: true,
  requireLowercase: true,
  requireDigit: true,
  requireSpecial: false,
  checkHIBP: true,
  checkCommonPasswords: true,
} as never;

// Only Switch.Content is interactive under HeroUI 3.2 (ATT-729), so the test-id wrapper is not the
// click target — the track inside it is. Same shape as labeledSwitch.test.tsx.
const toggle = (testId: string) =>
  fireEvent.click(screen.getByTestId(testId).querySelector('[data-slot="switch-control"]') as HTMLElement);

describe('RoleOverridesModal', () => {
  beforeEach(() => vi.clearAllMocks());

  it('does not discard in-progress toggles when the overrides list refetches', async () => {
    // The query client uses refetchOnWindowFocus with no staleTime, so `existing` gets a fresh
    // object identity on every focus. Seeding the whole draft from it in an effect meant tabbing
    // away mid-edit and back replaced all of that work with the server row — the exact ATT-868
    // clobber the rest of this section removes.
    const existing = { role: 'admin', minLength: null } as never;

    const { rerender } = render(
      <RoleOverridesModal role={'admin' as never} existing={existing} globalPolicy={GLOBAL_POLICY} onClose={vi.fn()} />,
    );

    toggle('override-admin-minLength-toggle');
    expect(screen.getByTestId('override-admin-minLength-value')).toHaveValue('12');

    // Same data, new identity — what a refetch produces.
    rerender(
      <RoleOverridesModal
        role={'admin' as never}
        existing={{ role: 'admin', minLength: null } as never}
        globalPolicy={GLOBAL_POLICY}

        onClose={vi.fn()}
      />,
    );

    expect(screen.getByTestId('override-admin-minLength-value')).toHaveValue('12');
  });

  it('sends the stored value for fields the operator did not touch', async () => {
    const existing = { role: 'admin', minLength: 20, requireSpecial: null } as never;

    render(
      <RoleOverridesModal role={'admin' as never} existing={existing} globalPolicy={GLOBAL_POLICY} onClose={vi.fn()} />,
    );

    // minLength is already overridden at 20 and is left alone; only requireSpecial is turned on.
    expect(screen.getByTestId('override-admin-minLength-value')).toHaveValue('20');
    toggle('override-admin-requireSpecial-toggle');
    await userEvent.click(screen.getByTestId('policy-override-save'));

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        path: { role: 'admin' },
        body: expect.objectContaining({ minLength: 20, requireSpecial: false }),
      }),
    );
  });

  it('blocks Save while an overridden number field is cleared', async () => {
    // A cleared NumberField is NaN, which JSON.stringify puts on the wire as null — and null is the
    // API's explicit "inherit". Without the guard, Save quietly weakens the role's policy under a
    // success toast.
    const existing = { role: 'admin', minLength: 20 } as never;

    render(
      <RoleOverridesModal role={'admin' as never} existing={existing} globalPolicy={GLOBAL_POLICY} onClose={vi.fn()} />,
    );

    await userEvent.clear(screen.getByTestId('override-admin-minLength-value'));
    // React Aria's NumberField parses on commit, not per keystroke — the NaN arrives on blur.
    await userEvent.tab();

    const save = screen.getByTestId('policy-override-save');
    expect(save).toBeDisabled();
    // The toggle still reads "override", so the modal must stay open with the field reachable.
    expect(screen.getByTestId('override-admin-minLength-value')).toBeInTheDocument();

    await userEvent.click(save);
    expect(upsert).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('puts a saved or removed override into the list without waiting for a refetch', () => {
    type Update = (current: object[] | undefined) => object[] | undefined;
    render(
      <RoleOverridesModal
        role={'admin' as never}
        existing={undefined}
        globalPolicy={GLOBAL_POLICY}
        onClose={vi.fn()}
      />,
    );
    const listAfter = (current: object[] | undefined) => (setList.mock.lastCall?.[1] as Update)(current);
    const vars = { path: { role: 'admin' } } as never;
    const saved = { role: 'admin', minLength: 16 };
    const other = { role: 'other', minLength: 20 };

    vi.mocked(useUpsertPasswordPolicyOverride).mock.lastCall?.[1]?.onSuccess?.(
      saved as never,
      vars,
      undefined,
      {} as never,
    );
    expect(setList.mock.lastCall?.[0]).toEqual(['overrides']);
    expect(listAfter([{ role: 'admin', minLength: 14 }, other])).toEqual([other, saved]);
    // The refetch after it cancels a request that is still running and would bring the old rows back.
    expect(refetchList).toHaveBeenLastCalledWith({ queryKey: ['overrides'] });
    expect(refetchList.mock.invocationCallOrder[0]).toBeGreaterThan(setList.mock.invocationCallOrder[0]);
    // A list that never loaded stays unknown.
    expect(listAfter(undefined)).toBeUndefined();

    vi.mocked(useDeletePasswordPolicyOverride).mock.lastCall?.[1]?.onSuccess?.(
      undefined as never,
      vars,
      undefined,
      {} as never,
    );
    expect(listAfter([saved, other])).toEqual([other]);
    expect(refetchList).toHaveBeenCalledTimes(2);
  });

  it.each([
    [400, 'errorToast.lengthConflict'],
    [500, 'errorToast.description'],
  ])('stays open and says why when the API answers %i', (status, description) => {
    const onClose = vi.fn();
    render(
      <RoleOverridesModal
        role={'admin' as never}
        existing={undefined}
        globalPolicy={GLOBAL_POLICY}
        onClose={onClose}
      />,
    );

    for (const hook of [useUpsertPasswordPolicyOverride, useDeletePasswordPolicyOverride]) {
      vi.mocked(hook).mock.lastCall?.[1]?.onError?.({ status } as never, {} as never, undefined, {} as never);
      expect(toastError).toHaveBeenLastCalledWith({ title: 'errorToast.title', description });
    }
    expect(toastError).toHaveBeenCalledTimes(2);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('removes the override when every field is turned back to inherit', async () => {
    const existing = { role: 'admin', minLength: 20 } as never;
    const onClose = vi.fn();

    render(
      <RoleOverridesModal role={'admin' as never} existing={existing} globalPolicy={GLOBAL_POLICY} onClose={onClose} />,
    );

    toggle('override-admin-minLength-toggle');
    await userEvent.click(screen.getByTestId('policy-override-save'));

    expect(remove).toHaveBeenCalledWith({ path: { role: 'admin' } });
    expect(upsert).not.toHaveBeenCalled();
  });
});
