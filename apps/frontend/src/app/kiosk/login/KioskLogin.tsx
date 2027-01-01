import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { focusPageHeading } from '../../../utils/page-transitions/useFocusPageHeading';
import { LoginForm } from '../../unauthorized/loginForm';
import { PasswordResetForm } from '../../unauthorized/password-reset/passwordResetForm';
import { useSignInMemory } from '../../unauthorized/useSignInMemory';

// Login gate shown on kiosk pages until a user authenticates.
export function KioskLogin() {
  const [view, setView] = useState<'login' | 'forgot'>('login');

  // A shared screen: what an earlier visitor typed and left behind is not for the next one.
  useLayoutEffect(() => useSignInMemory.setState({ identifier: '' }), []);

  // The address stays the same here, so the focus does not follow by itself as it does between pages.
  const shown = useRef(view);
  useEffect(() => {
    if (shown.current === view) return;
    shown.current = view;
    let isCancelled = false;
    void focusPageHeading(null, () => isCancelled);
    return () => {
      isCancelled = true;
    };
  }, [view]);

  return (
    <div className="w-full max-w-md mx-auto space-y-6">
      {view === 'login' && <LoginForm onForgotPassword={() => setView('forgot')} />}
      {view === 'forgot' && <PasswordResetForm onGoBack={() => setView('login')} />}
    </div>
  );
}
