import { Spinner } from '@heroui/react';
import { useRef, useState } from 'react';
import type { SetupFailure, SetupStart } from '../../../shared/setup';
import { checkController, startSetup } from '../api/client';
import { useMqttServersQuery } from '../api/queries';
import { useWagoTranslations } from '../i18n';
import { ConfirmStep } from './ConfirmStep';
import { FailureScreen } from './FailureScreen';
import { FindStep } from './FindStep';
import { PasswordStep } from './PasswordStep';

/** How Attraccess may log in to the controller. Kept in memory only, and only until the setup has started. */
export interface Login {
  address: string;
  username?: string;
  password?: string;
}

type Screen =
  | { kind: 'find' | 'checking' }
  | { kind: 'password'; wrong: boolean }
  | { kind: 'confirm'; model: string; firmware: string }
  | { kind: 'failed'; failure: SetupFailure };

const requestFailed = (): SetupFailure => ({
  code: 'step-failed',
  step: 'check',
  exitCode: null,
  at: new Date().toISOString(),
});

interface SetupWizardProps {
  /** A controller whose stored setup asked for its password. */
  passwordFor: string | null;
  onStarted: (setupId: number) => void;
  onOpen: (setupId: number) => void;
  onCancel: () => void;
}

/** Finding the controller and confirming that it may be erased. */
export function SetupWizard({ passwordFor, onStarted, onOpen, onCancel }: SetupWizardProps) {
  const { t } = useWagoTranslations();
  const servers = useMqttServersQuery().data;
  // With exactly one MQTT server there is nothing to choose; the server prefers the WAGO default.
  const mqttServerId = servers?.length === 1 ? servers[0].id : undefined;
  const [login, setLogin] = useState<Login>({ address: passwordFor ?? '' });
  const [screen, setScreen] = useState<Screen>(passwordFor ? { kind: 'password', wrong: false } : { kind: 'find' });
  const [starting, setStarting] = useState(false);
  // Enter can be pressed again before the button shows that it is busy.
  const inFlight = useRef(false);

  const refused = (failure: SetupFailure, used: Login) =>
    setScreen(
      failure.code === 'password-refused' ? { kind: 'password', wrong: !!used.password } : { kind: 'failed', failure },
    );

  async function check(next: Login) {
    setLogin(next);
    setScreen({ kind: 'checking' });
    try {
      const result = await checkController({ ...next, mqttServerId });
      if (result.ok === true) setScreen({ kind: 'confirm', model: result.model, firmware: result.firmware });
      else refused(result.failure, next);
    } catch {
      setScreen({ kind: 'failed', failure: requestFailed() });
    }
  }

  async function start(name: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setStarting(true);
    let result: SetupStart;
    try {
      result = await startSetup({ ...login, name, mqttServerId });
    } catch {
      result = { ok: false, failure: requestFailed() };
    }
    inFlight.current = false;
    setStarting(false);
    if (result.ok === true) onStarted(result.setup.id);
    else refused(result.failure, login);
  }

  const back = () => {
    setLogin({ address: '' });
    setScreen({ kind: 'find' });
  };

  switch (screen.kind) {
    case 'find':
      return <FindStep onSelect={(address) => void check({ address })} onOpen={onOpen} onCancel={onCancel} />;
    case 'checking':
      return (
        <div role="status" className="wg:flex wg:items-center wg:gap-3 wg:py-8">
          <Spinner size="sm" aria-hidden />
          {t('setup.checking')}
        </div>
      );
    case 'password':
      return (
        <PasswordStep
          initialUsername={login.username}
          wrong={screen.wrong}
          onSubmit={(username, password) => void check({ address: login.address, username, password })}
          onBack={back}
        />
      );
    case 'confirm':
      return (
        <ConfirmStep
          login={{ ...login, mqttServerId }}
          model={screen.model}
          starting={starting}
          onStart={(name) => void start(name)}
          onBack={back}
        />
      );
    case 'failed':
      return (
        <FailureScreen
          failure={screen.failure}
          address={login.address}
          erased={false}
          onRetry={() => void check(login)}
          onBack={back}
          onPassword={() => setScreen({ kind: 'password', wrong: false })}
        />
      );
  }
}
