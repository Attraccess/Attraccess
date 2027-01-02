import { ApiError } from '@attraccess/react-query-client';

/** What the generated client throws for a refused request, in the tests of the pages behind email links. */
export const refusal = (status: number, message: string, body: Record<string, unknown> = {}) =>
  new ApiError(
    { method: 'POST', url: '/users' },
    { url: '/users', ok: false, status, statusText: 'Refused', body: { message, ...body } },
    message,
  );
