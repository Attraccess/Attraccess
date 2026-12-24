import { Module } from '@nestjs/common';
import { UsersPersistenceModule } from '../../database/adapters/users/users-persistence.module';
import { PluginPermissionSyncService } from './plugin-permission-sync.service';
import { RbacService } from './rbac.service';
import { SsoProviderRolesService } from './sso-provider-roles.service';

@Module({
  imports: [UsersPersistenceModule],
  providers: [RbacService, SsoProviderRolesService, PluginPermissionSyncService],
  exports: [RbacService, SsoProviderRolesService],
})
export class RbacModule {}
