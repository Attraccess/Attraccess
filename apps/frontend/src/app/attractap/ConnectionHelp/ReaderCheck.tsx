import { SelectableCardList, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { ConnectScreen } from '../HardwareSetup/ConnectScreen';
import { AttractapSerialCommGate, AttractapSerialCommProvider } from '../HardwareSetup/SerialConfigurator/Auth';
import { useConfiguratorConnection } from '../HardwareSetup/useConfiguratorConnection';
import type { ReaderFinding } from './findings';
import { ReaderDiagnosis } from './ReaderDiagnosis';
import { SignPicker } from './SignPicker';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

const METHODS = ['connect', 'signs'] as const;
type Method = (typeof METHODS)[number];

interface ReaderCheckProps {
  finding: ReaderFinding | null;
  onFinding: (finding: ReaderFinding | null) => void;
}

/** Step 2: find out what is wrong with one reader, by asking it or by what it shows. */
export function ReaderCheck({ finding, onFinding }: Readonly<ReaderCheckProps>) {
  const { t } = useConnectionHelpTranslations();
  const connection = useConfiguratorConnection();
  const [method, setMethod] = useState<Method | null>(() => {
    if (finding?.source === 'manual') return 'signs';
    return finding || connection.kind ? 'connect' : null;
  });
  const choose = (next: Method | null) => {
    setMethod(next);
    onFinding(null);
  };

  return (
    <div className="flex flex-col gap-4">
      <SelectableCardList
        aria-label={t('reader.how')}
        selectionMode="single"
        items={[...METHODS]}
        selectedId={method}
        getItemId={(item) => item}
        getItemTextValue={(item) => t(`reader.methods.${item}.title`)}
        getItemDataCy={(item) => `connection-help-method-${item}`}
        onSelectionChange={(id) => choose(id as Method | null)}
        renderItem={(item) => (
          <>
            <span className="font-medium">{t(`reader.methods.${item}.title`)}</span>
            <span className="text-sm text-muted">{t(`reader.methods.${item}.text`)}</span>
          </>
        )}
      />
      {method === 'signs' && (
        <SignPicker selectedSign={finding?.source === 'manual' ? finding.sign : null} onFinding={onFinding} />
      )}
      {method === 'connect' && !connection.kind && connection.closedAfterPairing && (
        <StatusAlert status="success" title={t('reader.connected.title')}>
          {t('reader.connected.text')}
        </StatusAlert>
      )}
      {method === 'connect' && !connection.kind && (
        <>
          <p className="text-sm text-muted">{t('reader.securedHint')}</p>
          <ConnectScreen bluetoothLost={connection.bluetoothLost} />
        </>
      )}
      {method === 'connect' && connection.kind && (
        // Keyed so switching between USB and Bluetooth starts a fresh session.
        <AttractapSerialCommProvider key={connection.kind}>
          <AttractapSerialCommGate>
            <ReaderDiagnosis onFinding={onFinding} onPickSign={() => choose('signs')} />
          </AttractapSerialCommGate>
        </AttractapSerialCommProvider>
      )}
    </div>
  );
}
