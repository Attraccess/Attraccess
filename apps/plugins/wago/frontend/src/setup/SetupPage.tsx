import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SetupFollow } from './SetupFollow';
import { SetupWizard, type SetUpAgain, type StoredSetup } from './SetupWizard';

interface SetupPageProps {
  onAdded: (deviceId: string) => void;
  onCancel: () => void;
}

/** Adding a WAGO controller. A started setup has its own address (`?setup=`), so reloading and links lead to it. */
export function SetupPage({ onAdded, onCancel }: SetupPageProps) {
  const [params, setParams] = useSearchParams();
  const [restart, setRestart] = useState<{ stored?: StoredSetup } | null>(null);
  const setupId = Number(params.get('setup')) || null;
  const againId = Number(params.get('again')) || null;
  const [again] = useState<SetUpAgain | undefined>(() =>
    againId
      ? { controllerId: againId, address: params.get('address') ?? '', name: params.get('name') ?? '' }
      : undefined,
  );
  const open = (id: number | null) => setParams(id ? { setup: String(id) } : {}, { replace: true });

  if (setupId !== null)
    return (
      <SetupFollow
        key={setupId}
        id={setupId}
        onAdded={onAdded}
        onRestart={(stored) => {
          setRestart({ stored });
          open(null);
        }}
      />
    );
  return (
    <SetupWizard
      restart={restart}
      again={again}
      onStarted={(id) => {
        setRestart(null);
        open(id);
      }}
      onOpen={open}
      onCancel={onCancel}
    />
  );
}
