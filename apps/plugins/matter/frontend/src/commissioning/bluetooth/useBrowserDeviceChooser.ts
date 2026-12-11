import { useEffect, useRef, useState } from 'react';
import type { CodeDiscriminator } from '../setupCodeDiscriminator';
import { discriminatorMatches, type MatterAdvertisement } from './matterServiceData';
import { chooseMatterDevice, readMatterAdvertisement } from './webBluetooth';
import type { MatterBluetoothDevice } from './webBluetoothTypes';

export interface BrowserChoice {
  device: MatterBluetoothDevice;
  advertisement: MatterAdvertisement | null;
}

export type ChooserProblem = 'cancelled' | 'denied' | 'failed';

/**
 * The browser's own device chooser for the Bluetooth step (BluetoothStep, BrowserChooserNotices). `choose` must run in
 * a click or key handler. A chosen device goes straight to `onChosen`, so choosing it also starts; one whose
 * advertisement names another device than the code is held back as `mismatch` instead, before any pairing. A choice that
 * completes after the step was left starts nothing.
 */
export function useBrowserDeviceChooser(
  codeDiscriminator: CodeDiscriminator | null,
  onChosen: (choice: BrowserChoice) => void,
): { choose: () => Promise<void>; busy: boolean; problem: ChooserProblem | null; mismatch: boolean } {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ChooserProblem | null>(null);
  const [mismatch, setMismatch] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const choose = async () => {
    setBusy(true);
    setProblem(null);
    setMismatch(false);
    try {
      const device = await chooseMatterDevice();
      const advertisement = await readMatterAdvertisement(device);
      if (!mounted.current) return;
      if (advertisement && !discriminatorMatches(advertisement.discriminator, codeDiscriminator)) setMismatch(true);
      else onChosen({ device, advertisement });
    } catch (error) {
      if (!mounted.current) return;
      const name = error instanceof DOMException ? error.name : '';
      setProblem(
        name === 'NotFoundError'
          ? 'cancelled'
          : name === 'NotAllowedError' || name === 'SecurityError'
            ? 'denied'
            : 'failed',
      );
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  return { choose, busy, problem, mismatch };
}
