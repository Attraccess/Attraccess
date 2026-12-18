import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ReservationsApiError, getFutureBookingsCount, getResourceSettings, updateResourceSettings } from '../api';
import { useReservationsTranslations } from '../i18n';
import { describeError } from '../lib/errors';
import { useInvalidateReservations } from '../lib/queries';
import type { ResourceSettings, ResourceSettingsValues } from '../lib/types';
import { validateSettingsForm } from '../lib/validation';
import { changedFields, comparable, pick, toValues, type SettingsField } from './settingsValues';

/**
 * One settings entry's view of a resource's reservation settings: it edits only `fields`, and saving sends only those
 * of them whose value differs from the settings last loaded. The server merges them under its resource lock, so other
 * entries' saved or unsaved edits stay untouched, and so does a field another manager saved meanwhile unless this entry
 * changed it too (then the later save wins). `guardDisable` asks before switching reservations off while bookings are
 * ahead.
 */
export function useSettingsItem<F extends SettingsField>(
  resourceId: number,
  fields: readonly F[],
  guardDisable = false,
) {
  const { t } = useReservationsTranslations();
  const invalidate = useInvalidateReservations();
  const queryClient = useQueryClient();
  const settingsKey = ['reservations', 'settings', resourceId];
  const query = useQuery({
    queryKey: settingsKey,
    queryFn: () => getResourceSettings(resourceId),
    retry: false,
    refetchOnWindowFocus: false,
  });
  // Only the fields edited here, so a field left alone always shows, and saves, what the server has.
  const [draft, setDraft] = useState<Partial<Pick<ResourceSettingsValues, F>> | null>(null);
  const [confirmDisable, setConfirmDisable] = useState<number | null>(null);
  const [success, setSuccess] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const server = useMemo(() => (query.data ? toValues(query.data) : null), [query.data]);
  const values = useMemo(() => (server ? { ...server, ...draft } : null), [server, draft]);
  const errors = useMemo(() => {
    if (!values) return {};
    return Object.fromEntries(
      Object.entries(validateSettingsForm(values)).filter(([key]) =>
        fields.some((field) => key === field || key.startsWith(`${field}.`)),
      ),
    );
  }, [values, fields]);
  const dirty = Boolean(values && server && comparable(values, fields) !== comparable(server, fields));

  const isDoor = query.data?.isDoor === true;
  const save = useMutation({
    mutationFn: (cancelFutureBookings?: boolean) =>
      updateResourceSettings(resourceId, {
        // A door reports check-in as off whatever is stored, and offers no switch for it, so it is not sent.
        ...pick(
          values as ResourceSettingsValues,
          changedFields(values as ResourceSettingsValues, server as ResourceSettingsValues, fields).filter(
            (field) => !isDoor || field !== 'checkInEnabled',
          ),
        ),
        cancelFutureBookings,
      }),
    onSuccess: (result) => {
      // The saved settings show at once, before the draft goes; the other reservation views reload.
      queryClient.setQueryData<ResourceSettings>(settingsKey, result.settings);
      setConfirmDisable(null);
      setDraft(null);
      setSuccess(result.cancelledBookings);
      void invalidate();
    },
    onError: (failure) => {
      setConfirmDisable(null);
      if (failure instanceof ReservationsApiError && failure.code === 'FUTURE_BOOKINGS_EXIST') {
        setConfirmDisable(failure.count ?? 0);
        return;
      }
      setError(describeError(failure, t));
    },
  });

  const checkAndSave = async () => {
    if (!values || !server) return;
    if (guardDisable && server.enabled && !values.enabled) {
      try {
        const { count } = await getFutureBookingsCount(resourceId);
        if (count > 0) {
          setConfirmDisable(count);
          return;
        }
      } catch (failure) {
        setError(describeError(failure, t));
        return;
      }
    }
    save.mutate(undefined);
  };

  return {
    query,
    values,
    isDoor,
    errors,
    dirty,
    invalid: Object.keys(errors).length > 0,
    isSaving: save.isPending,
    set: <K extends F>(key: K, value: ResourceSettingsValues[K]) =>
      setDraft((current) => ({ ...current, [key]: value })),
    checkAndSave,
    confirmDisable,
    /** Keeps reservations on after a cancelled warning, since the server still has them enabled. */
    cancelDisable: () => {
      setConfirmDisable(null);
      setDraft((current) => (current ? { ...current, enabled: true } : current));
    },
    confirmAndSave: () => save.mutate(true),
    success,
    closeSuccess: () => setSuccess(null),
    error,
    closeError: () => setError(null),
  };
}
