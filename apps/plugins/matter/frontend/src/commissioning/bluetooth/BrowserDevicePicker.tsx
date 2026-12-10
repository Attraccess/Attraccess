import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useMatterTranslations } from '../../i18n';
import { discriminatorMatches, type MatterAdvertisement } from './matterServiceData';
import { chooseMatterDevice, readMatterAdvertisement, type WebBluetoothSupport } from './webBluetooth';
import type { MatterBluetoothDevice } from './webBluetoothTypes';

export interface BrowserChoice {
  device: MatterBluetoothDevice;
  advertisement: MatterAdvertisement | null;
}

type ChooserProblem = 'cancelled' | 'denied' | 'failed';

/**
 * The browser path of the Bluetooth step: the browser's own device chooser, filtered to Matter devices. Where the
 * browser can read the chosen device's advertisement, a device whose discriminator does not fit the code is named
 * before any pairing starts.
 */
export function BrowserDevicePicker({
  support,
  codeDiscriminator,
  chosen,
  onChoose,
}: Readonly<{
  support: WebBluetoothSupport;
  codeDiscriminator: { value: number; short: boolean } | null;
  chosen: BrowserChoice | null;
  onChoose: (choice: BrowserChoice) => void;
}>) {
  const { t } = useMatterTranslations();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ChooserProblem | null>(null);

  const choose = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const device = await chooseMatterDevice();
      onChoose({ device, advertisement: await readMatterAdvertisement(device) });
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      setProblem(
        name === 'NotFoundError'
          ? 'cancelled'
          : name === 'NotAllowedError' || name === 'SecurityError'
            ? 'denied'
            : 'failed',
      );
    } finally {
      setBusy(false);
    }
  };

  const mismatch =
    chosen?.advertisement !== null &&
    chosen?.advertisement !== undefined &&
    codeDiscriminator !== null &&
    !discriminatorMatches(chosen.advertisement.discriminator, codeDiscriminator);

  return (
    <div className="mt:flex mt:flex-col mt:gap-3" data-cy="matter-browser-picker">
      {support === 'best_effort' && (
        <StatusAlert
          status="warning"
          title={t('commissioning.bluetooth.browser.bestEffortTitle')}
          data-cy="matter-browser-best-effort"
        >
          {t('commissioning.bluetooth.browser.bestEffort')}
        </StatusAlert>
      )}
      <div>
        <Button variant="secondary" isPending={busy} onPress={() => void choose()} data-cy="matter-browser-choose">
          {t(chosen ? 'commissioning.bluetooth.browser.chooseAgain' : 'commissioning.bluetooth.browser.choose')}
        </Button>
      </div>
      {problem && (
        <StatusAlert
          status={problem === 'cancelled' ? 'accent' : 'danger'}
          data-cy={`matter-browser-problem-${problem}`}
        >
          {t(`commissioning.bluetooth.browser.problem.${problem}`)}
        </StatusAlert>
      )}
      {chosen && (
        <p className="mt:text-sm" data-cy="matter-browser-chosen">
          {t('commissioning.bluetooth.browser.chosen', {
            device: chosen.device.name ?? t('commissioning.bluetooth.browser.unnamed'),
          })}
        </p>
      )}
      {mismatch && (
        <StatusAlert
          status="warning"
          title={t('commissioning.bluetooth.browser.mismatchTitle')}
          data-cy="matter-browser-mismatch"
        >
          {t('commissioning.bluetooth.browser.mismatch')}
        </StatusAlert>
      )}
    </div>
  );
}
