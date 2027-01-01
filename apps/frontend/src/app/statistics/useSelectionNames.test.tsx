import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PropsWithChildren } from 'react';
import { expect, it, vi } from 'vitest';
import * as sdk from '@attraccess/react-query-client/sdk';
import { sdkResult } from '../../test-utils/sdk-mock';
import { useSelectionNames } from './useSelectionNames';

vi.mock('@attraccess/react-query-client/sdk', async (importOriginal) =>
  (await import('../../test-utils/sdk-mock')).spyOnSdk(await importOriginal<object>()),
);

const person = (id: number, firstName: string) => ({ id, username: firstName, firstName, lastName: null });

it('keeps the names it knows while those of a changed selection load, and calls nobody unknown until then', async () => {
  let answer: (people: object[]) => void = () => undefined;
  vi.mocked(sdk.findMany)
    .mockResolvedValueOnce(sdkResult({ data: [person(7, 'Ada')] }) as never)
    .mockReturnValueOnce(new Promise((resolve) => (answer = (data) => resolve(sdkResult({ data })))) as never);
  const client = new QueryClient();
  const { result, rerender } = renderHook(
    (userIds: number[]) => useSelectionNames({ userIds, resourceIds: [], hideNames: false }),
    {
      initialProps: [7],
      wrapper: ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  await waitFor(() => expect(result.current.peopleSummary([7])).toBe('Ada'));

  rerender([7, 99]);
  expect(result.current.peopleSummary([7, 99])).toBe('Ada, Loading…');
  expect(result.current.isUnknownPerson(99)).toBe(false);

  answer([person(7, 'Ada')]);
  await waitFor(() => expect(result.current.isUnknownPerson(99)).toBe(true));
  expect(result.current.peopleSummary([7, 99])).toBe('Ada, Unknown person (#99)');
});
