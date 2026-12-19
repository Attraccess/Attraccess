import type { ReactNode } from 'react';
import { RouterProvider } from '@heroui/react';
import { useNavigate } from 'react-router-dom';

/**
 * HeroUI's `RouterProvider` on the test's router, as `app.tsx` sets it up: without it, a table row link from
 * `getRowHref` (or any other react-aria link) navigates the window instead of the `MemoryRouter`. Put it inside the
 * `MemoryRouter`.
 */
export function HeroUIRouter({ children }: Readonly<{ children: ReactNode }>) {
  const navigate = useNavigate();
  return <RouterProvider navigate={navigate}>{children}</RouterProvider>;
}
