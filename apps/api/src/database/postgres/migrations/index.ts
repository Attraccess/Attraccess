import { PostgresBaseline1760000000000 } from './1760000000000-baseline';
import { PostgresImportSqlite1760000000001 } from './1760000000001-import-sqlite';
import { PostgresGlobalForms1795700000000 } from './1795700000000-global-forms';
import { PostgresUserNames1796000000000 } from './1796000000000-user-names';
import { AttractapNfcCapability1796100000000 } from './1796100000000-attractap-nfc-capability';
import { AttractapDropBridgeResourceLinks1796100000001 } from './1796100000001-attractap-drop-bridge-resource-links';
import { SessionDurationLimits1796200000000 } from './1796200000000-session-duration-limits';
import { SessionEndingSoonEmailTemplate1796200000001 } from './1796200000001-session-ending-soon-email-template';
import { FormImages1796200000002 } from './1796200000002-form-images';
import { RoleNetworkActions1796200000003 } from './1796200000003-role-network-actions';
import { ResourceListVisibility1796300000000 } from './1796300000000-resource-list-visibility';
import { PermittedResourceIndexes1796300000001 } from './1796300000001-permitted-resource-indexes';
import { NfcCardType1796300000002 } from './1796300000002-nfc-card-type';
import { AttractapSecureConversion1796300000003 } from './1796300000003-attractap-secure-conversion';
import { BillingTransactionReferenceIndexes1796400000000 } from './1796400000000-billing-transaction-reference-indexes';
import { DiscardZeroUsageBills1796400000001 } from './1796400000001-discard-zero-usage-bills';
import { ResourceMeterArchive1796400000002 } from './1796400000002-resource-meter-archive';
import { ResourceMaintenanceCheck1796500000000 } from './1796500000000-resource-maintenance-check';
import { NfcCardUniqueUid1796500000100 } from './1796500000100-nfc-card-unique-uid';
import { ProjectSwitch1796500000200 } from './1796500000200-project-switch';
import { ReleaseDecisions1796600000000 } from './1796600000000-release-decisions';
import { ScadaFeed1796600000001 } from './1796600000001-scada-feed';
import { ScadaFeedPersonalDataRevision1796600000002 } from './1796600000002-scada-feed-personal-data-revision';
import { BillingManagerReportsExport1796600000003 } from './1796600000003-billing-manager-reports-export';
import { ResourceHealthNotificationGrace1796700000000 } from './1796700000000-resource-health-notification-grace';
import { MaintenanceCompletedBackfill1796700000001 } from './1796700000001-maintenance-completed-backfill';
import { ScadaFeedPublishValuesAfterBirth1796700000002 } from './1796700000002-scada-feed-publish-values-after-birth';
import { PluginDataRecords1796750000000 } from './1796750000000-plugin-data-records';
import { ResourceFlows1796800000000 } from './1796800000000-resource-flows';
import { FlowVariables1796900000000 } from './1796900000000-flow-variables';
import { IntroductionConversations1797000000000 } from './1797000000000-introduction-conversations';
import { TwoFactorRecovery1797100000000 } from './1797100000000-two-factor-recovery';
import { SecurityNoticeEmailTemplate1797100000001 } from './1797100000001-security-notice-email-template';
import { DevicesInCore1797200000000 } from './1797200000000-devices-in-core';
import { EmailLayoutWebsiteLink1797300000000 } from './1797300000000-email-layout-website-link';
import { FlowEditorMode1797400000000 } from './1797400000000-flow-editor-mode';
import { SplitReceiptEmail1797500000000 } from './1797500000000-split-receipt-email';
import { HttpAndMqttDeviceTables1797600000000 } from './1797600000000-http-and-mqtt-device-tables';
import { GermanFormalEmailTranslations1797700000000 } from './1797700000000-german-formal-email-translations';
import { EmailLayoutNotificationPreferences1797700000001 } from './1797700000001-email-layout-notification-preferences';
import { OperationalAlerts1797800000000 } from './1797800000000-operational-alerts';
import { SystemAlertEmailTemplate1797800000001 } from './1797800000001-system-alert-email-template';
import { MqttServerDropManagementPort1797900000000 } from './1797900000000-mqtt-server-drop-management-port';
import { DeviceWithoutTypeAndModel1797900000001 } from './1797900000001-device-without-type-and-model';
import { FlowEditLease1798000000000 } from './1798000000000-flow-edit-lease';
import { RetrainingEmailConditionals1798100000000 } from './1798100000000-retraining-email-conditionals';
import { CompanionAutoLogoff1798100000000 } from './1798100000000-companion-auto-logoff';
import { MqttClientIdModes1798200000000 } from './1798200000000-mqtt-client-id-modes';
import { ListSortCollation1798300000000 } from './1798300000000-list-sort-collation';
import { InstallationState1798400000000 } from './1798400000000-installation-state';
import { OrphanedSsoRoleAssignments1798500000000 } from './1798500000000-orphaned-sso-role-assignments';
import { FailedSessionEnd1798600000000 } from './1798600000000-failed-session-end';
import { MachineHelpConversations1798600000001 } from './1798600000001-machine-help-conversations';
import { DevicePictures1798700000000 } from './1798700000000-device-pictures';
import { SsoAccessRemovedEmailTemplate1798800000000 } from './1798800000000-sso-access-removed-email-template';
import { PasswordPolicyDropRotation1798900000000 } from './1798900000000-password-policy-drop-rotation';
import { UniqueResourceIntroductions1798900000000 } from './1798900000000-unique-resource-introductions';
import { DeletedAccountRecords1798900000001 } from './1798900000001-deleted-account-records';
import { CompanionIpad1799000000000 } from './1799000000000-companion-ipad';
import { MqttDeviceKeptBeside1799100000000 } from './1799100000000-mqtt-device-kept-beside';
import { DeviceDesiredStates1799200000000 } from './1799200000000-device-desired-states';
import { CompanionPinAudit1799300000000 } from './1799300000000-companion-pin-audit';
import { StatisticsSavedViews1799400000000 } from './1799400000000-statistics-saved-views';
import { SsoEmailLinking1799500000000 } from './1799500000000-sso-email-linking';

/** The released PostgreSQL migration track, in order. Later schema changes are appended here as new migrations. */
export const postgresMigrations = [
  PostgresBaseline1760000000000,
  PostgresImportSqlite1760000000001,
  PostgresGlobalForms1795700000000,
  PostgresUserNames1796000000000,
  AttractapNfcCapability1796100000000,
  AttractapDropBridgeResourceLinks1796100000001,
  SessionDurationLimits1796200000000,
  SessionEndingSoonEmailTemplate1796200000001,
  FormImages1796200000002,
  RoleNetworkActions1796200000003,
  ResourceListVisibility1796300000000,
  PermittedResourceIndexes1796300000001,
  NfcCardType1796300000002,
  AttractapSecureConversion1796300000003,
  BillingTransactionReferenceIndexes1796400000000,
  DiscardZeroUsageBills1796400000001,
  ResourceMeterArchive1796400000002,
  ResourceMaintenanceCheck1796500000000,
  NfcCardUniqueUid1796500000100,
  ProjectSwitch1796500000200,
  ReleaseDecisions1796600000000,
  ScadaFeed1796600000001,
  ScadaFeedPersonalDataRevision1796600000002,
  BillingManagerReportsExport1796600000003,
  ResourceHealthNotificationGrace1796700000000,
  MaintenanceCompletedBackfill1796700000001,
  ScadaFeedPublishValuesAfterBirth1796700000002,
  PluginDataRecords1796750000000,
  ResourceFlows1796800000000,
  FlowVariables1796900000000,
  IntroductionConversations1797000000000,
  TwoFactorRecovery1797100000000,
  SecurityNoticeEmailTemplate1797100000001,
  DevicesInCore1797200000000,
  EmailLayoutWebsiteLink1797300000000,
  FlowEditorMode1797400000000,
  SplitReceiptEmail1797500000000,
  HttpAndMqttDeviceTables1797600000000,
  GermanFormalEmailTranslations1797700000000,
  EmailLayoutNotificationPreferences1797700000001,
  OperationalAlerts1797800000000,
  SystemAlertEmailTemplate1797800000001,
  MqttServerDropManagementPort1797900000000,
  DeviceWithoutTypeAndModel1797900000001,
  FlowEditLease1798000000000,
  RetrainingEmailConditionals1798100000000,
  CompanionAutoLogoff1798100000000,
  MqttClientIdModes1798200000000,
  ListSortCollation1798300000000,
  InstallationState1798400000000,
  OrphanedSsoRoleAssignments1798500000000,
  FailedSessionEnd1798600000000,
  MachineHelpConversations1798600000001,
  DevicePictures1798700000000,
  SsoAccessRemovedEmailTemplate1798800000000,
  PasswordPolicyDropRotation1798900000000,
  UniqueResourceIntroductions1798900000000,
  DeletedAccountRecords1798900000001,
  CompanionIpad1799000000000,
  MqttDeviceKeptBeside1799100000000,
  DeviceDesiredStates1799200000000,
  CompanionPinAudit1799300000000,
  StatisticsSavedViews1799400000000,
  SsoEmailLinking1799500000000,
];
