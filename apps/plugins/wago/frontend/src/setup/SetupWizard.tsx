import { Spinner } from '@heroui/react';
import { useEffect, useRef, useState } from 'react';
import type { SetupFailure, SetupStart, SetupView } from '../../../shared/setup';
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

/** A stored setup whose controller asked for its password. */
export type StoredSetup = Pick<SetupView, 'address' | 'name' | 'erased'>;

type Screen =
  | { kind: 'find'; takeFocus: boolean }
  | { kind: 'checking' }
  | { kind: 'password'; wrong: boolean }
  | { kind: 'confirm'; model: string; firmware: string }
  | { kind: 'failed'; failure: SetupFailure };

const requestFailed = (): SetupFailure => ({
  code: 'step-failed',
  step: 'check',
  exitCode: null,
  at: new Date().toISOString(),
});

/** A registered controller being set up again: it keeps its name, configuration and flows. */
export interface SetUpAgain {
  controllerId: number;
  /** Empty when Attraccess does not know it. */
  address: string;
  name: string;
}

interface SetupWizardProps {
  /** Set when coming back from a stored setup, with that setup when its password is what is needed. */
  restart: { stored?: StoredSetup } | null;
  onStarted: (setupId: number) => void;
  onOpen: (setupId: number) => void;
  onCancel: () => void;
  again?: SetUpAgain;
}

/** Finding the controller and confirming that it may be erased. */
export function SetupWizard({ restart, again, onStarted, onOpen, onCancel }: SetupWizardProps) {
  const { t } = useWagoTranslations();
  const servers = useMqttServersQuery().data;
  // With exactly one MQTT server there is nothing to choose; the server prefers the WAGO default.
  const mqttServerId = servers?.length === 1 ? servers[0].id : undefined;
  const [stored, setStored] = useState(restart?.stored);
  const [login, setLogin] = useState<Login>({ address: stored?.address ?? again?.address ?? '' });
  const [name, setName] = useState(stored?.name ?? again?.name ?? '');
  const controllerId = again?.controllerId;
  const [screen, setScreen] = useState<Screen>(
    stored ? { kind: 'password', wrong: false } : { kind: 'find', takeFocus: restart !== null },
  );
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
      const result = await checkController({ ...next, mqttServerId, controllerId });
      if (result.ok === true) setScreen({ kind: 'confirm', model: result.model, firmware: result.firmware });
      else refused(result.failure, next);
    } catch {
      setScreen({ kind: 'failed', failure: requestFailed() });
    }
  }

  async function start(chosenName: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setName(chosenName);
    setStarting(true);
    let result: SetupStart;
    try {
      result = await startSetup({ ...login, name: chosenName, mqttServerId, controllerId });
    } catch {
      result = { ok: false, failure: requestFailed() };
    }
    inFlight.current = false;
    setStarting(false);
    if (result.ok === true) onStarted(result.setup.id);
    else refused(result.failure, login);
  }

  // The address of a controller that is set up again is known: check it without asking to find it.
  const checkAgain = useRef(!stored && !!again?.address);
  useEffect(() => {
    if (!checkAgain.current) return;
    checkAgain.current = false;
    void check({ address: again?.address ?? '' });
  });

  const back = () => {
    setStored(undefined);
    setLogin({ address: '' });
    setName('');
    setScreen({ kind: 'find', takeFocus: true });
  };

  switch (screen.kind) {
    case 'find':
      return (
        <FindStep
          takeFocus={screen.takeFocus}
          onSelect={(address) => void check({ address })}
          onOpen={onOpen}
          onCancel={onCancel}
        />
      );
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
          initialName={name}
          starting={starting}
          onStart={(chosenName) => void start(chosenName)}
          onBack={back}
        />
      );
    case 'failed':
      return (
        <FailureScreen
          failure={screen.failure}
          address={login.address}
          erased={stored?.erased ?? false}
          onRetry={() => void check(login)}
          onBack={back}
          onPassword={() => setScreen({ kind: 'password', wrong: false })}
        />
      );
  }
}
