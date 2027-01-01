import {
  useChangeUserUsername,
  useFindManyKey,
  useGetOneUserById,
  useGetOneUserByIdKey,
} from '@attraccess/react-query-client';
import { cn, Description, TextField, Label, Input } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { HTMLAttributes, useCallback, useMemo } from 'react';

import de from './de.json';
import en from './en.json';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../../../components/toastProvider';
import { useServerFormValues } from '../../../../../hooks/useServerFormValues';
import { isSsoLinkedUser } from '../../../../../components/userNameForm/isSsoLinkedUser';
import { ApiError } from '@attraccess/react-query-client';

interface Props {
  userId: number;
}

const EMPTY_VALUES = { username: '' };

export function ChangeUsernameForm({ userId, ...divProps }: Props & Omit<HTMLAttributes<HTMLDivElement>, 'children'>) {
  const queryClient = useQueryClient();

  const { t } = useTranslations({ en, de });
  const { success: showSuccess, error: showError } = useToastMessage();

  const { data: user, isLoading: isLoadingUser } = useGetOneUserById({ path: { id: userId } });

  const serverValues = useMemo(() => user && { username: user.username }, [user]);
  const { values, setValues, acceptSaved } = useServerFormValues({
    serverValues,
    emptyValues: EMPTY_VALUES,
    recordKey: userId,
  });
  const { username } = values;
  // The server refuses to rename SSO users.
  const isSsoManaged = isSsoLinkedUser(user);

  const { mutate, isPending } = useChangeUserUsername(undefined, {
    onSuccess: (saved, { body }) => {
      acceptSaved({ username: body.username }, { username: saved.username });
      queryClient.invalidateQueries({
        queryKey: [useGetOneUserByIdKey],
      });
      queryClient.invalidateQueries({
        queryKey: [useFindManyKey],
      });
      showSuccess({ title: t('messages.updated') });
    },
    onError: (rawError) => {
      let messageToDisplay = t('errors.updateFailed');
      if (rawError instanceof ApiError) {
        const body = rawError.body as { message?: string | string[] } | undefined;
        const msg = Array.isArray(body?.message) ? body?.message[0] : body?.message;
        if (typeof msg === 'string' && msg.trim().length > 0) {
          const lower = msg.toLowerCase();
          if (lower.includes('once per day')) {
            messageToDisplay = t('errors.oncePerDay');
          } else if (lower === 'username already exists') {
            messageToDisplay = t('errors.taken');
          } else {
            messageToDisplay = msg;
          }
        }
      } else if (rawError instanceof Error && rawError.message) {
        messageToDisplay = rawError.message;
      }
      showError({ title: messageToDisplay });
    },
  });

  const onSubmit = useCallback(() => {
    mutate({
      path: { id: userId },
      body: {
        username,
      },
    });
  }, [mutate, username, userId]);

  return (
    <div {...divProps} className={cn(divProps.className, 'flex flex-col gap-4')}>
      <TextField
        value={username}
        onChange={(username) => setValues({ username })}
        isDisabled={isLoadingUser}
        isReadOnly={isSsoManaged}
      >
        <Label>{t('username.label')}</Label>
        <Input />
        {isSsoManaged ? <Description>{t('username.ssoManaged')}</Description> : null}
      </TextField>
      {isSsoManaged ? null : (
        <div className="flex w-full justify-end">
          <Button variant="primary" isPending={isPending} onPress={onSubmit}>
            {t('actions.save')}
          </Button>
        </div>
      )}
    </div>
  );
}
