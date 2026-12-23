import { OmitType } from '@nestjs/swagger';
import { UpdateSystemSettingsDto } from './update-system-settings.dto';

/**
 * What can be stored without signing in while no user exists. The server settings are left out: whom the server trusts
 * must not be decided by someone the administrator never sees.
 */
export class FirstTimeSetupSettingsDto extends OmitType(UpdateSystemSettingsDto, ['server'] as const) {}
