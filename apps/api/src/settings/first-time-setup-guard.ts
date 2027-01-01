import { ForbiddenException } from '@nestjs/common';
import type { SettingsService } from './settings.service';

/** Refuses once an account exists. The wizard recognises the refusal by its text and goes to its last step. */
export async function assertFirstTimeSetupAvailable(
  settings: Pick<SettingsService, 'isFirstTimeSetupAvailable'>,
): Promise<void> {
  if (!(await settings.isFirstTimeSetupAvailable())) {
    throw new ForbiddenException('First-time setup is no longer available');
  }
}
