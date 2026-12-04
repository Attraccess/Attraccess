import { LiveUpdatesModule } from '../live-updates/live-updates.module';
import { AppController } from './app.controller';
import { AuditModule } from '../audit/audit.module';
import { AppService } from './app.service';
import { UsersAndAuthModule } from '../users-and-auth/users-and-auth.module';
import { DatabaseConnectionModule } from '../database/adapters/common/database-connection.module';
import { ResourcesModule } from '../resources/resources.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import storageConfigObject, { StorageConfigType } from '../config/storage.config';
import appConfiguration from '../config/app.config';
import { AppConfigType } from '../config/app.config';
import { ServeStaticModule } from '@nestjs/serve-static';
import { cdnServeStaticOptions } from './cdn-serve-static';
import { resolve } from 'path';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { Logger, Module, OnModuleInit } from '@nestjs/common';
import { SecurityModule } from '../common/security/security.module';
import { PluginModule } from '../plugin-system/plugin.module';
import { AttractapModule } from '../attractap/attractap.module';
import { CompanionModule } from '../companion/companion.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { EmailTemplateModule } from '../email-template/email-template.module';
import { EmailLayoutModule } from '../email-layout/email-layout.module';
import sessionConfig from '../config/session.config';
import valkeyConfig from '../config/valkey.config';
import { ClusterModule } from '../cluster/cluster.module';
import { ValkeyModule } from '../valkey/valkey.module';
import { LicenseModule } from '../license/license.module';
import { LicenseService } from '../license/license.service';
import { BillingModule } from '../billing/billing.module';
import { EncryptionModule } from '../encryption/encryption.module';
import { ProjectsModule } from '../projects/projects.module';
import { SettingsModule } from '../settings/settings.module';
import { NetworkRestrictionModule } from '../network-restriction/network-restriction.module';
import { SettingsService } from '../settings/settings.service';
import { MetricsModule } from '../metrics/metrics.module';
import { VersionModule } from '../version/version.module';
import { MessagingModule } from '../messaging/messaging.module';
import { PushModule } from '../push/push.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { DashboardModule } from '../dashboard/dashboard.module';
import { McpModule } from '../mcp/mcp.module';

import { ReleaseDecisionModule } from '../resources/release-decisions/release-decision.module';
import { ScadaModule } from '../scada/scada.module';

const logger = new Logger('AppModule');

@Module({
  imports: [
    ConfigModule.forRoot({
      load: [appConfiguration, storageConfigObject, sessionConfig, valkeyConfig],
      isGlobal: true,
    }),

    ValkeyModule,
    ClusterModule,
    EventEmitterModule.forRoot(),
    ScheduleModule.forRoot(),
    UsersAndAuthModule,
    SettingsModule,
    NetworkRestrictionModule,
    SecurityModule,
    DatabaseConnectionModule,
    AuditModule,
    ReleaseDecisionModule,
    ResourcesModule,
    ServeStaticModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const appConfig = configService.get<AppConfigType>('app');
        if (!appConfig || !appConfig.STATIC_DOCS_FILE_PATH) {
          logger.error('STATIC_DOCS_FILE_PATH not configured. Docs will not be served.');
          return [];
        }
        const resolvedDocsPath = resolve(appConfig.STATIC_DOCS_FILE_PATH);

        logger.log(`Serving docs from (via config): ${resolvedDocsPath}`);

        return [
          {
            rootPath: resolvedDocsPath,
            serveRoot: '/docs',
            renderPath: '/__docs_noop__',
          },
        ];
      },
    }),
    ServeStaticModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const storageConfig = configService.get<StorageConfigType>('storage');
        if (!storageConfig || !storageConfig.cdn.root) {
          logger.error('CDN_ROOT not configured. CDN will not be served.');
          return [];
        }

        const cdnRoot = resolve(storageConfig.cdn.root);
        logger.log(`Serving cdn files from (via config): ${cdnRoot}`);
        return [cdnServeStaticOptions(cdnRoot, storageConfig.cdn.serveRoot)];
      },
    }),
    ServeStaticModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const appConfig = configService.get<AppConfigType>('app');
        if (!appConfig || !appConfig.STATIC_FRONTEND_FILE_PATH) {
          logger.error('STATIC_FRONTEND_FILE_PATH not configured. Frontend will not be served.');
          return [];
        }
        const resolvedFrontendPath = resolve(appConfig.STATIC_FRONTEND_FILE_PATH);
        logger.log(`Serving frontend from (via config): ${resolvedFrontendPath}`);
        return [
          {
            rootPath: resolvedFrontendPath,
            exclude: ['/api/{*path}', '/docs/{*path}', '/cdn/{*path}', '/.well-known/{*path}'],
          },
        ];
      },
    }),
    MetricsModule,
    VersionModule,
    PluginModule.forRoot(),
    AttractapModule,
    CompanionModule,
    AnalyticsModule,
    EmailTemplateModule,
    EmailLayoutModule,
    LicenseModule,
    BillingModule,
    EncryptionModule,
    ProjectsModule,
    MessagingModule,
    PushModule,
    NotificationsModule,
    DashboardModule,
    McpModule,
    LiveUpdatesModule,
    ScadaModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule implements OnModuleInit {
  constructor(
    private readonly licenseService: LicenseService,
    private readonly settingsService: SettingsService,
  ) {}

  async onModuleInit() {
    try {
      const licenseKeys = await this.settingsService.getLicenseKeys();
      if (licenseKeys.length === 0) {
        logger.warn('No license key configured yet. Skipping initial license validation.');
        return;
      }

      for (const key of await this.licenseService.getLicenseKeyStates()) {
        if (!key.valid) logger.warn(`License key ${key.id} is not valid (${key.reason}) and grants nothing.`);
      }
      await this.licenseService.verifyLicense();
    } catch (error) {
      logger.error(error);
      // Let main's bootstrap handler drain configured destinations before exit.
      throw error;
    }
  }
}
