import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SetupFollow } from './SetupFollow';
import { SetupWizard } from './SetupWizard';

interface SetupPageProps {
  onAdded: (deviceId: string) => void;
  onCancel: () => void;
}

/** Adding a WAGO controller. A started setup has its own address (`?setup=`), so reloading and links lead to it. */
export function SetupPage({ onAdded, onCancel }: SetupPageProps) {
  const [params, setParams] = useSearchParams();
  const [passwordFor, setPasswordFor] = useState<string | null>(null);
  const setupId = Number(params.get('setup')) || null;
  const open = (id: number | null) => setParams(id ? { setup: String(id) } : {}, { replace: true });

  if (setupId !== null)
    return (
      <SetupFollow
        key={setupId}
        id={setupId}
        onAdded={onAdded}
        onRestart={(address) => {
          setPasswordFor(address ?? null);
          open(null);
        }}
      />
    );
  return (
    <SetupWizard
      passwordFor={passwordFor}
      onStarted={(id) => {
        setPasswordFor(null);
        open(id);
      }}
      onOpen={open}
      onCancel={onCancel}
    />
  );
}
