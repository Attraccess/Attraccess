import { useLocation } from 'react-router-dom';
import { cn } from '@heroui/react';
import { InstallAppButton } from '../pwa-install';
import { useAuth } from '../hooks/useAuth';
import { ThemeToggle } from './themeToggle';

/**
 * The controls of pages without the app shell: install the app and switch light/dark. They sit in the page's header and
 * scroll away with it, so they never cover content. Nothing is shown once the shell offers them (signed in).
 */
export function SignedOutControls({ className }: Readonly<{ className?: string }>) {
  const { isAuthenticated, needsTwoFactorSetup } = useAuth();
  const { pathname } = useLocation();
  if (isAuthenticated && !needsTwoFactorSetup) return null;

  return (
    <div className={cn('flex shrink-0 gap-1', className)} data-cy="signed-out-controls">
      {/* A kiosk is a shared terminal: nobody installs the app there. */}
      {!pathname.startsWith('/kiosk/') && <InstallAppButton />}
      <ThemeToggle />
    </div>
  );
}
