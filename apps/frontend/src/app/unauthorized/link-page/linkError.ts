import type { ApiError } from '@attraccess/react-query-client';

/** Whether the server refused the link itself, so that trying the same link again cannot help. */
export function isDeadLinkError(error: unknown): boolean {
  const { status } = (error ?? {}) as Partial<ApiError>;
  return status === 400 || status === 401 || status === 403;
}
