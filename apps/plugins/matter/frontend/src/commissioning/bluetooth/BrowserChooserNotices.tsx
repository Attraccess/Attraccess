import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../../i18n';
import type { ChooserProblem } from './useBrowserDeviceChooser';
import type { WebBluetoothSupport } from './webBluetooth';

/**
 * What the browser path of the Bluetooth step has to say, if anything: a browser that may not work, a chooser that was
 * closed or refused, or a chosen device the code does not belong to (useBrowserDeviceChooser).
 */
export function BrowserChooserNotices({
  support,
  problem,
  mismatch,
}: Readonly<{ support: WebBluetoothSupport; problem: ChooserProblem | null; mismatch: boolean }>) {
  const { t } = useMatterTranslations();
  return (
    <>
      {support === 'best_effort' && (
        <StatusAlert status="warning" data-cy="matter-browser-best-effort">
          {t('commissioning.bluetooth.browser.bestEffort')}
        </StatusAlert>
      )}
      {problem && (
        <StatusAlert
          status={problem === 'cancelled' ? 'accent' : 'danger'}
          data-cy={`matter-browser-problem-${problem}`}
        >
          {t(`commissioning.bluetooth.browser.problem.${problem}`)}
        </StatusAlert>
      )}
      {mismatch && (
        <StatusAlert status="warning" data-cy="matter-browser-mismatch">
          {t('commissioning.bluetooth.mismatch')}
        </StatusAlert>
      )}
    </>
  );
}
