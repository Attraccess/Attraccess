import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Registry, collectDefaultMetrics, Counter, Gauge, Histogram } from '@prometheus-io/client';
import { PluginService } from '../plugin-system/plugin.service';
import { createIdentityMetrics } from './definitions/identity.metrics';
import { createResourcesMetrics } from './definitions/resources.metrics';
import { createDevicesMetrics } from './definitions/devices.metrics';
import { createOperationsMetrics } from './definitions/operations.metrics';
import { GAUGE_COUNT_READER, GaugeCountReader } from './metrics-readers.port';

@Injectable()
export class MetricsService implements OnModuleInit {
  private readonly logger = new Logger(MetricsService.name);
  public readonly registry: Registry;
  private readonly refreshers: Array<() => Promise<void>> = [];

  public readonly authLoginTotal: Counter<string>;
  public readonly authActiveSessions: Gauge<string>;
  public readonly authSsoLoginTotal: Counter<string>;
  public readonly authSsoLoginFailuresTotal: Counter<string>;
  public readonly authSsoPermissionResyncTotal: Counter<string>;
  public readonly authSsoRefreshTokenMissingTotal: Counter<string>;
  public readonly auth2faUsageTotal: Counter<string>;

  public readonly usersTotal: Gauge<string>;
  public readonly usersRegisteredTotal: Counter<string>;
  public readonly usersLocaleSyncsTotal: Counter<string>;
  public readonly usersPerLocale: Gauge<string>;

  public readonly resourcesTotal: Gauge<string>;
  public readonly resourceUsageSessionsActive: Gauge<string>;
  public readonly resourceUsageSessionsTotal: Counter<string>;
  public readonly resourceUsageDurationSeconds: Histogram<string>;
  public readonly resourceGroupsTotal: Gauge<string>;
  public readonly resourceIntroductionsTotal: Counter<string>;
  public readonly resourceMaintenanceTotal: Counter<string>;
  public readonly resourceMaintenanceOverdue: Gauge<string>;

  public readonly attractapDevicesConnected: Gauge<string>;
  public readonly attractapModuleAvailable: Gauge<string>;
  public readonly readerUiOpenAlerts: Gauge<string>;
  public readonly attractapReaderConnected: Gauge<string>;
  public readonly attractapNfcTapsTotal: Counter<string>;
  public readonly attractapFirmwareUpdatesTotal: Counter<string>;
  public readonly attractapCrashReportsTotal: Counter<string>;
  public readonly attractapResetReportsLastHour: Gauge<string>;
  public readonly attractapResetReportReadersLastHour: Gauge<string>;

  public readonly billingTransactionsTotal: Counter<string>;
  public readonly billingTransactionAmount: Histogram<string>;

  public readonly projectsTotal: Gauge<string>;

  public readonly emailSentTotal: Counter<string>;

  public readonly mqttServersTotal: Gauge<string>;
  public readonly mqttServersHealthy: Gauge<string>;
  public readonly operationalAlertsTotal: Counter<string>;
  public readonly operationalAlertsOpen: Gauge<string>;

  public readonly pluginsLoaded: Gauge<string>;

  public readonly companionDownloadsTotal: Counter<string>;

  public readonly authorizationCacheRequestsTotal: Counter<string>;
  public readonly authorizationCacheSize: Gauge<string>;
  public readonly maintenanceUsageQueryWindowDays: Histogram<string>;

  constructor(@Inject(GAUGE_COUNT_READER) private readonly gaugeCounts: GaugeCountReader) {
    this.registry = new Registry();
    // prom-client did not export the event loop utilization; leave it out so /metrics keeps the same series. Its sampling
    // timer cannot be stopped, so it gets the longest delay a timer takes instead of the default 100 ms.
    collectDefaultMetrics({ register: this.registry, eventLoopUtilizationTimeout: 2 ** 31 - 1 });
    this.registry.removeSingleMetric('nodejs_eventloop_utilization_summary');
    this.registry.removeSingleMetric('nodejs_eventloop_utilization_histogram');
    const identity = createIdentityMetrics(this.registry);
    this.authLoginTotal = identity.authLoginTotal;
    this.authActiveSessions = identity.authActiveSessions;
    this.authSsoLoginTotal = identity.authSsoLoginTotal;
    this.authSsoLoginFailuresTotal = identity.authSsoLoginFailuresTotal;
    this.authSsoPermissionResyncTotal = identity.authSsoPermissionResyncTotal;
    this.authSsoRefreshTokenMissingTotal = identity.authSsoRefreshTokenMissingTotal;
    this.auth2faUsageTotal = identity.auth2faUsageTotal;
    this.usersTotal = identity.usersTotal;
    this.usersRegisteredTotal = identity.usersRegisteredTotal;
    this.usersLocaleSyncsTotal = identity.usersLocaleSyncsTotal;
    this.usersPerLocale = identity.usersPerLocale;
    const resources = createResourcesMetrics(this.registry);
    this.resourcesTotal = resources.resourcesTotal;
    this.resourceUsageSessionsActive = resources.resourceUsageSessionsActive;
    this.resourceUsageSessionsTotal = resources.resourceUsageSessionsTotal;
    this.resourceUsageDurationSeconds = resources.resourceUsageDurationSeconds;
    this.resourceGroupsTotal = resources.resourceGroupsTotal;
    this.resourceIntroductionsTotal = resources.resourceIntroductionsTotal;
    this.resourceMaintenanceTotal = resources.resourceMaintenanceTotal;
    this.resourceMaintenanceOverdue = resources.resourceMaintenanceOverdue;
    const devices = createDevicesMetrics(this.registry);
    this.attractapDevicesConnected = devices.attractapDevicesConnected;
    this.attractapModuleAvailable = devices.attractapModuleAvailable;
    this.readerUiOpenAlerts = devices.readerUiOpenAlerts;
    this.attractapReaderConnected = devices.attractapReaderConnected;
    this.attractapNfcTapsTotal = devices.attractapNfcTapsTotal;
    this.attractapFirmwareUpdatesTotal = devices.attractapFirmwareUpdatesTotal;
    this.attractapCrashReportsTotal = devices.attractapCrashReportsTotal;
    this.attractapResetReportsLastHour = devices.attractapResetReportsLastHour;
    this.attractapResetReportReadersLastHour = devices.attractapResetReportReadersLastHour;
    const operations = createOperationsMetrics(this.registry);
    this.billingTransactionsTotal = operations.billingTransactionsTotal;
    this.billingTransactionAmount = operations.billingTransactionAmount;
    this.projectsTotal = operations.projectsTotal;
    this.emailSentTotal = operations.emailSentTotal;
    this.mqttServersTotal = operations.mqttServersTotal;
    this.mqttServersHealthy = operations.mqttServersHealthy;
    this.operationalAlertsTotal = operations.operationalAlertsTotal;
    this.operationalAlertsOpen = operations.operationalAlertsOpen;
    this.pluginsLoaded = operations.pluginsLoaded;
    this.companionDownloadsTotal = operations.companionDownloadsTotal;
    this.authorizationCacheRequestsTotal = operations.authorizationCacheRequestsTotal;
    this.authorizationCacheSize = operations.authorizationCacheSize;
    this.maintenanceUsageQueryWindowDays = operations.maintenanceUsageQueryWindowDays;
  }

  async onModuleInit(): Promise<void> {
    this.logger.log('Initializing gauge metrics from database...');
    const {
      users,
      resources,
      projects,
      resourceGroups: groups,
      mqttServers,
      activeUsageSessions,
      activeAuthSessions,
      usersPerLocale,
    } = await this.gaugeCounts.readInitialGaugeCounts();

    this.usersTotal.set(users);
    this.resourcesTotal.set(resources);
    this.projectsTotal.set(projects);
    this.resourceGroupsTotal.set(groups);
    this.mqttServersTotal.set(mqttServers);
    this.resourceUsageSessionsActive.set(activeUsageSessions);
    this.authActiveSessions.set(activeAuthSessions);
    for (const row of usersPerLocale) {
      this.usersPerLocale.set({ locale: row.locale ?? 'en' }, row.count);
    }

    try {
      this.pluginsLoaded.set(PluginService.getPlugins().length);
    } catch (err) {
      this.logger.warn(`Could not enumerate plugins for metric: ${(err as Error).message}`);
      this.pluginsLoaded.set(0);
    }

    this.logger.log(
      `Gauge metrics initialized: users=${users}, resources=${resources}, projects=${projects}, groups=${groups}, mqttServers=${mqttServers}, activeUsageSessions=${activeUsageSessions}, activeAuthSessions=${activeAuthSessions}`,
    );
  }

  /** Registers work that must finish (or fail the scrape) before each metrics collection. */
  registerRefresher(refresh: () => Promise<void>): void {
    this.refreshers.push(refresh);
  }

  async getMetrics(): Promise<string> {
    await Promise.all(this.refreshers.map((refresh) => refresh()));
    return this.registry.metrics();
  }

  getContentType(): string {
    return this.registry.contentType;
  }
}
