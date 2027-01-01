import { afterEach, describe, expect, it, vi } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { ApiError, UseGetCurrentKeyFn } from '@attraccess/react-query-client';
import { DEFAULT_RETRIES, queryClient } from './queryClient';

const apiError = (status: number) =>
  new ApiError(
    { method: 'GET', url: '/api/example' },
    { url: '/api/example', ok: false, status, statusText: String(status), body: undefined },
    String(status),
  );

const retry = queryClient.getDefaultOptions().queries?.retry as (failureCount: number, error: unknown) => boolean;

describe('queryClient retry rule', () => {
  it('does not retry a 403', () => {
    expect(retry(0, apiError(403))).toBe(false);
  });

  it('does not retry a 404', () => {
    expect(retry(0, apiError(404))).toBe(false);
  });

  it(`retries other failures up to ${DEFAULT_RETRIES} times`, () => {
    for (let failureCount = 0; failureCount < DEFAULT_RETRIES; failureCount++) {
      expect(retry(failureCount, apiError(500))).toBe(true);
    }
    expect(retry(DEFAULT_RETRIES, apiError(500))).toBe(false);
    expect(retry(0, new TypeError('Failed to fetch'))).toBe(true);
  });

  it('keeps retrying a 401 for other queries (unchanged app-wide behaviour)', () => {
    expect(retry(0, apiError(401))).toBe(true);
  });
});

describe('queryClient after a 401 (ATT-1549)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
  });

  const refuse = (queryKey: string[]) =>
    queryClient
      .fetchQuery({ queryKey, retry: false, queryFn: async () => Promise.reject(apiError(401)) })
      .catch(() => undefined);

  it('asks for the current user again when another request is refused while a user is loaded', async () => {
    const recheck = vi.spyOn(queryClient, 'refetchQueries').mockResolvedValue();
    queryClient.setQueryData(UseGetCurrentKeyFn(), { id: 7 });

    await refuse(['projects']);
    await queryClient
      .getMutationCache()
      .build(queryClient, { mutationFn: async () => Promise.reject(apiError(401)) })
      .execute(undefined)
      .catch(() => undefined);

    expect(recheck).toHaveBeenCalledTimes(2);
    expect(recheck).toHaveBeenCalledWith({ queryKey: UseGetCurrentKeyFn(), exact: true }, { cancelRefetch: false });
  });

  it('does nothing while signed out, for other errors, or for the current-user request itself', async () => {
    const recheck = vi.spyOn(queryClient, 'refetchQueries').mockResolvedValue();
    await refuse(['projects']);
    queryClient.setQueryData(UseGetCurrentKeyFn(), { id: 7 });
    await queryClient
      .fetchQuery({ queryKey: ['other'], retry: false, queryFn: async () => Promise.reject(apiError(500)) })
      .catch(() => undefined);
    await refuse(UseGetCurrentKeyFn() as unknown as string[]);
    expect(recheck).not.toHaveBeenCalled();
  });
});

describe('queryClient offline', () => {
  afterEach(() => {
    onlineManager.setOnline(true);
    queryClient.clear();
  });

  it('runs an action at once and lets it fail, instead of holding it until the connection returns', async () => {
    onlineManager.setOnline(false);
    const send = vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')));

    await expect(
      queryClient.getMutationCache().build(queryClient, { mutationFn: send }).execute(undefined),
    ).rejects.toThrow('Failed to fetch');
    expect(send).toHaveBeenCalledTimes(1);
  });
});
