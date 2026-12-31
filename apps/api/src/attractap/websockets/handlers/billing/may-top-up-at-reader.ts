import type { SumUpService } from '../../../../billing/sumup/sumup.service';
import { serverSettings } from '../../../../settings/server-settings';

/** Whether a reader may offer a top-up to someone without enough balance; never while billing is hidden. */
export async function mayTopUpAtReader(sumUp: Pick<SumUpService, 'getIsEnabled'>): Promise<boolean> {
  return !serverSettings().hideBilling && (await sumUp.getIsEnabled());
}
