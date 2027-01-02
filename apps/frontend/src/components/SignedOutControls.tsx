import { useLocation } from 'react-router-dom';
import { cn } from '@heroui/react';
import { InstallAppButton } from '../pwa-install';
import { useIsBarePluginPage } from '../app/plugins/useIsBarePluginPage';
import { useAuth } from '../hooks/useAuth';
import { ThemeToggle } from './themeToggle';
import { LanguageSwitch } from './LanguageSwitch';

/**
 * The controls of pages without the app shell: install the app, switch the language and light/dark. They sit in the
 * page's header and scroll away with it, so they never cover content. Nothing is shown once the shell offers them
 * (signed in), nor on plugin pages without the shell, even while those ask for a sign-in: the install prompts are
 * missing there too.
 */
export function SignedOutControls({ className }: Readonly<{ className?: string }>) {
  const { isAuthenticated, needsTwoFactorSetup } = useAuth();
  const { pathname } = useLocation();
  const isBarePluginPage = useIsBarePluginPage(pathname);
  if ((isAuthenticated && !needsTwoFactorSetup) || isBarePluginPage) return null;

  return (
    <div className={cn('flex shrink-0 gap-1', className)} data-cy="signed-out-controls">
      {/* A kiosk is a shared terminal: nobody installs the app there. */}
      {!pathname.startsWith('/kiosk/') && <InstallAppButton />}
      <LanguageSwitch />
      <ThemeToggle />
    </div>
  );
}
