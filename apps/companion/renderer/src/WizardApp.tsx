import { ThemeToggle } from '@attraccess/ui';
import { useEffect, useState } from 'react';
import { DoneStep } from './steps/DoneStep';
import { LoadingStep } from './steps/LoadingStep';
import { PermissionsStep } from './steps/PermissionsStep';
import { PinEntryStep } from './steps/PinEntryStep';
import { PinSetupStep } from './steps/PinSetupStep';
import { RegisterStep } from './steps/RegisterStep';
import { SettingsStep } from './steps/SettingsStep';
import { UnsentStep } from './steps/UnsentStep';
import { UrlStep } from './steps/UrlStep';
import { t } from './translate';
import type { CompanionSettings, Permissions, Step } from './types';

export function WizardApp() {
  const [step, setStep] = useState<Step>('loading');
  const [serverUrl, setServerUrl] = useState('');
  const [connectError, setConnectError] = useState('');
  const [statusText, setStatusText] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [deviceId, setDeviceId] = useState<number | null>(null);
  const [perms, setPerms] = useState<Permissions | null>(null);
  const [pendingAction, setPendingAction] = useState<'settings' | 'quit' | 'admin-override' | null>(null);
  const [registered, setRegistered] = useState(false);
  const [connected, setConnected] = useState(false);

  const [disconnecting, setDisconnecting] = useState(false);
  /** Entries for the audit log that would be lost. */
  const [unsent, setUnsent] = useState(0);

  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinSetupError, setPinSetupError] = useState('');

  const [pinEntry, setPinEntry] = useState('');
  const [pinEntryError, setPinEntryError] = useState('');
  const [checkingPin, setCheckingPin] = useState(false);

  const [appSettings, setAppSettings] = useState<CompanionSettings>({
    idleTimeoutMinutes: 15,
    foregroundApp: true,
    usbDevices: true,
  });

  useEffect(() => {
    window.companion.onInit(async ({ serverUrl: saved, requirePin, registered: reg, connected: conn }) => {
      if (saved) setServerUrl(saved);
      setRegistered(reg);
      setConnected(conn);

      // Load settings on init
      window.companion
        .getSettings()
        .then(setAppSettings)
        .catch(() => undefined);

      if (requirePin) {
        setPendingAction(requirePin);
        setStep('pin-entry');
        return;
      }

      const [p, pinSet] = await Promise.all([window.companion.getPermissions(), window.companion.isPinSet()]);
      setPerms(p);

      // PIN is mandatory: route to setup whenever none is set, not just on a
      // brand-new install (already-registered devices must get prompted too).
      if (p.needed && !p.accessibility) {
        setStep('permissions');
      } else if (!pinSet) {
        setStep('pin-setup');
      } else {
        setStep('url');
      }
    });

    window.companion.onWsStatus((s) => {
      setConnected(s === 'connected');
      setStatusText(s === 'connected' ? t('setup.wsConnected') : t('setup.wsReconnecting'));
    });
    window.companion.onRegistered(({ id }) => {
      setDeviceId(id);
      setStep('done');
    });
  }, []);

  useEffect(() => {
    if (step !== 'permissions') return;
    const id = setInterval(async () => {
      const [p, pinSet] = await Promise.all([window.companion.getPermissions(), window.companion.isPinSet()]);
      setPerms(p);
      if (p.accessibility) {
        clearInterval(id);
        setStep(!pinSet ? 'pin-setup' : 'url');
      }
    }, 1000);
    return () => clearInterval(id);
  }, [step]);

  async function handleGrantAccessibility() {
    const p = await window.companion.requestPermission('accessibility');
    setPerms(p);
    if (p.accessibility) {
      const pinSet = await window.companion.isPinSet();
      setStep(!pinSet ? 'pin-setup' : 'url');
    }
  }

  async function handleSetPin() {
    if (pinInput.length < 4) {
      setPinSetupError(t('pin.setup.tooShort'));
      return;
    }
    if (pinInput !== pinConfirm) {
      setPinSetupError(t('pin.setup.mismatch'));
      return;
    }
    await window.companion.savePin(pinInput);
    setPinInput('');
    setPinConfirm('');
    setPinSetupError('');
    setStep('url');
  }

  /** Every try gets an entry in the audit log, so a second press while one runs must not be another one. */
  async function submitPin() {
    setCheckingPin(true);
    await handleVerifyPin().finally(() => setCheckingPin(false));
  }

  async function handleVerifyPin() {
    if (pendingAction === 'admin-override') {
      // Main process re-verifies the PIN itself; treat a false return as wrong PIN
      const ok = await window.companion.enableAdminOverride(pinEntry);
      if (!ok) {
        setPinEntryError(t('pin.incorrect'));
      } else {
        setPinEntry(''); // clear plaintext PIN on success — window closes via main process
      }
      return;
    }
    const ok = await window.companion.verifyPin(pinEntry);
    if (!ok) {
      setPinEntryError(t('pin.incorrect'));
      return;
    }
    setPinEntry(''); // clear plaintext PIN — settings path keeps the window open
    setPinEntryError('');
    if (pendingAction === 'quit') {
      await window.companion.confirmQuit();
    } else {
      setStep('url');
    }
  }

  async function handleDisconnect(isLossConfirmed = false) {
    setDisconnecting(true);
    const result = await window.companion.disconnect(isLossConfirmed);
    setDisconnecting(false);
    if (result.status === 'unsent') return setUnsent(result.count);
    setUnsent(0);
    if (result.status === 'pin-required') {
      setPendingAction('settings');
      setStep('pin-entry');
      return;
    }
    setRegistered(false);
    setConnected(false);
    setConnectError('');
  }

  async function handleConnect() {
    const url = serverUrl.trim().replace(/\/$/, '');
    if (!url) {
      setConnectError(t('connection.urlMissing'));
      return;
    }
    setConnectError('');
    setConnecting(true);

    const ok = await window.companion.checkHealth(url);
    if (!ok) {
      setConnectError(t('connection.unreachable'));
      setConnecting(false);
      return;
    }

    setStep('register');
    try {
      await window.companion.register(url);
    } catch {
      setConnectError(t('permissions.requiredBeforeConnect'));
      setStep('permissions');
      setConnecting(false);
    }
  }

  const pinAction = pendingAction ?? 'settings';
  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex shrink-0 justify-end px-4 pt-2">
        <ThemeToggle label={t('setup.darkMode')} />
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
        <section className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center gap-4 px-8 py-4">
          {step === 'loading' && <LoadingStep />}
          {step === 'permissions' && <PermissionsStep perms={perms} onGrant={handleGrantAccessibility} />}
          {step === 'pin-setup' && (
            <PinSetupStep
              pinInput={pinInput}
              pinConfirm={pinConfirm}
              error={pinSetupError}
              onPinInputChange={setPinInput}
              onPinConfirmChange={setPinConfirm}
              onSubmit={handleSetPin}
            />
          )}
          {step === 'pin-entry' && (
            <PinEntryStep
              title={t(`pin.${pinAction}.title`)}
              description={t(`pin.${pinAction}.description`)}
              submitLabel={t(`pin.${pinAction}.submit`)}
              pinEntry={pinEntry}
              error={pinEntryError}
              isChecking={checkingPin}
              onPinEntryChange={setPinEntry}
              onSubmit={submitPin}
            />
          )}
          {step === 'url' && unsent > 0 && (
            <UnsentStep
              count={unsent}
              disconnecting={disconnecting}
              onConfirm={() => handleDisconnect(true)}
              onBack={() => setUnsent(0)}
            />
          )}
          {step === 'url' && unsent === 0 && (
            <UrlStep
              serverUrl={serverUrl}
              connectError={connectError}
              connecting={connecting}
              registered={registered}
              connected={connected}
              disconnecting={disconnecting}
              onServerUrlChange={setServerUrl}
              onConnect={handleConnect}
              onDisconnect={pendingAction === 'settings' ? () => handleDisconnect() : undefined}
              onChangePin={pendingAction === 'settings' ? () => setStep('pin-setup') : undefined}
              onOpenSettings={pendingAction === 'settings' ? () => setStep('settings') : undefined}
            />
          )}
          {step === 'settings' && (
            <SettingsStep
              settings={appSettings}
              onSave={async (s) => {
                await window.companion.saveSettings(s);
                setAppSettings(s);
                setStep('url');
              }}
              onBack={() => setStep('url')}
            />
          )}
          {step === 'register' && <RegisterStep statusText={statusText} />}
          {step === 'done' && <DoneStep deviceId={deviceId} />}
        </section>
      </main>
    </div>
  );
}
