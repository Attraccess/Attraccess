import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

/** A fresh cache per test, as the host provides one per page: no answer leaks from one test into the next. */
export const createTestQueryClient = () => new QueryClient();

/** `QueryClientProvider` with its own client, or the given one, for `render` and `renderHook` wrappers. */
export function TestQueryProvider({ client, children }: Readonly<{ client?: QueryClient; children: ReactNode }>) {
  const [own] = useState(createTestQueryClient);
  return <QueryClientProvider client={client ?? own}>{children}</QueryClientProvider>;
}
