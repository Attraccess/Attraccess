import { Module } from '@nestjs/common';
import { EmailService } from './email.service';
import { PluginEmailService } from './plugin-email.service';
import { SessionEndingSoonEmailService } from './session-ending-soon-email.service';
import { SecurityNoticeEmailService } from './security-notice-email.service';
import { SystemAlertEmailService } from './system-alert-email.service';
import { EmailTemplateModule } from '../email-template/email-template.module';
import { EmailLayoutModule } from '../email-layout/email-layout.module';
import { SettingsModule } from '../settings/settings.module';
import { EmailPersistenceModule } from '../database/adapters/email/email-persistence.module';

@Module({
  imports: [EmailTemplateModule, EmailLayoutModule, SettingsModule, EmailPersistenceModule],
  providers: [
    EmailService,
    PluginEmailService,
    SessionEndingSoonEmailService,
    SecurityNoticeEmailService,
    SystemAlertEmailService,
  ],
  exports: [
    EmailService,
    PluginEmailService,
    SessionEndingSoonEmailService,
    SecurityNoticeEmailService,
    SystemAlertEmailService,
  ],
})
export class EmailModule {}
