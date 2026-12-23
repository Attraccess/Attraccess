import { Test, TestingModule } from '@nestjs/testing';
import { MetricsService } from './metrics.service';
import { GAUGE_COUNT_READER, InitialGaugeCounts } from './metrics-readers.port';

describe('MetricsService', () => {
  let service: MetricsService;

  const counts: InitialGaugeCounts = {
    users: 10,
    resources: 5,
    projects: 3,
    resourceGroups: 2,
    mqttServers: 1,
    activeUsageSessions: 4,
    activeAuthSessions: 7,
    usersPerLocale: [{ locale: 'en', count: 10 }],
  };
  const gaugeCounts = { readInitialGaugeCounts: jest.fn() };

  beforeEach(async () => {
    gaugeCounts.readInitialGaugeCounts.mockResolvedValue(counts);
    const module: TestingModule = await Test.createTestingModule({
      providers: [MetricsService, { provide: GAUGE_COUNT_READER, useValue: gaugeCounts }],
    }).compile();

    service = module.get<MetricsService>(MetricsService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('fails the scrape instead of serving stale or zero values when a refresher fails', async () => {
    const metrics = jest.spyOn(service.registry, 'metrics');
    service.registerRefresher(() => Promise.reject(new Error('database unavailable')));
    await expect(service.getMetrics()).rejects.toThrow('database unavailable');
    expect(metrics).not.toHaveBeenCalled();
  });

  describe('metric naming (issue #9: attraccess_ prefix)', () => {
    it('all custom metrics use attraccess_ prefix', async () => {
      const metricsOutput = await service.getMetrics();
      const customMetricLines = metricsOutput
        .split('\n')
        .filter((l) => l.startsWith('# HELP') && !l.includes('nodejs_') && !l.includes('process_'));

      for (const line of customMetricLines) {
        const metricName = line.replace('# HELP ', '').split(' ')[0];
        expect(metricName).toMatch(/^attraccess_/);
      }
    });
  });

  it('exports the default Node.js and process metrics prom-client had, and no others', () => {
    const linuxOnly = ['process_heap_bytes', 'process_max_fds', 'process_open_fds', 'process_virtual_memory_bytes'];
    const names = service.registry.getMetricsAsArray().map(({ name }) => name);
    expect(names.filter((name) => /^(nodejs|process)_/.test(name) && !linuxOnly.includes(name)).sort()).toEqual([
      'nodejs_active_handles',
      'nodejs_active_handles_total',
      'nodejs_active_requests',
      'nodejs_active_requests_total',
      'nodejs_active_resources',
      'nodejs_active_resources_total',
      'nodejs_eventloop_lag_max_seconds',
      'nodejs_eventloop_lag_mean_seconds',
      'nodejs_eventloop_lag_min_seconds',
      'nodejs_eventloop_lag_p50_seconds',
      'nodejs_eventloop_lag_p90_seconds',
      'nodejs_eventloop_lag_p99_seconds',
      'nodejs_eventloop_lag_seconds',
      'nodejs_eventloop_lag_stddev_seconds',
      'nodejs_external_memory_bytes',
      'nodejs_gc_duration_seconds',
      'nodejs_heap_size_total_bytes',
      'nodejs_heap_size_used_bytes',
      'nodejs_heap_space_size_available_bytes',
      'nodejs_heap_space_size_total_bytes',
      'nodejs_heap_space_size_used_bytes',
      'nodejs_version_info',
      'process_cpu_seconds_total',
      'process_cpu_system_seconds_total',
      'process_cpu_user_seconds_total',
      'process_resident_memory_bytes',
      'process_start_time_seconds',
    ]);
  });

  describe('metric help text (issue #10: billing histogram)', () => {
    it('billingTransactionAmount help mentions base currency units', async () => {
      const metrics = await service.getMetrics();
      expect(metrics).toContain('Billing transaction amounts in base currency units');
    });
  });

  describe('onModuleInit — gauge initialization from database', () => {
    it('initializes gauges from database counts', async () => {
      await service.onModuleInit();

      const metricsOutput = await service.getMetrics();
      expect(metricsOutput).toContain('attraccess_users_total 10');
      expect(metricsOutput).toContain('attraccess_resources_total 5');
      expect(metricsOutput).toContain('attraccess_projects_total 3');
      expect(metricsOutput).toContain('attraccess_resource_groups_total 2');
      expect(metricsOutput).toContain('attraccess_mqtt_servers_total 1');
      expect(metricsOutput).toContain('attraccess_resource_usage_sessions_active 4');
      expect(metricsOutput).toContain('attraccess_auth_active_sessions 7');
    });

    it('reads the counts once through the gauge count reader', async () => {
      await service.onModuleInit();

      expect(gaugeCounts.readInitialGaugeCounts).toHaveBeenCalledTimes(1);
    });

    it('seeds usersPerLocale gauge from locale GROUP BY query', async () => {
      gaugeCounts.readInitialGaugeCounts.mockResolvedValueOnce({
        ...counts,
        usersPerLocale: [
          { locale: 'en', count: 8 },
          { locale: 'de-DE', count: 2 },
        ],
      });
      await service.onModuleInit();

      const metricsOutput = await service.getMetrics();
      expect(metricsOutput).toContain('attraccess_users_per_locale{locale="en"} 8');
      expect(metricsOutput).toContain('attraccess_users_per_locale{locale="de-DE"} 2');
    });
  });

  describe('getMetrics', () => {
    it('returns a string containing prometheus-formatted metrics', async () => {
      const metrics = await service.getMetrics();
      expect(typeof metrics).toBe('string');
      expect(metrics).toContain('attraccess_users_total');
    });
  });

  describe('getContentType', () => {
    it('returns a valid prometheus content type', () => {
      const contentType = service.getContentType();
      expect(contentType).toContain('text/');
    });
  });

  describe('previously unused metrics are now declared (issue #6)', () => {
    it('pluginsLoaded gauge is defined', () => {
      expect(service.pluginsLoaded).toBeDefined();
    });

    it('authActiveSessions gauge is defined', () => {
      expect(service.authActiveSessions).toBeDefined();
    });

    it('auth2faUsageTotal counter is defined', () => {
      expect(service.auth2faUsageTotal).toBeDefined();
    });

    it('authSsoLoginFailuresTotal counter is defined with provider type and reason labels', async () => {
      service.authSsoLoginFailuresTotal.inc({ provider_type: 'oidc', reason: 'invalid_assertion' });

      const metrics = await service.getMetrics();
      expect(metrics).toContain(
        'attraccess_auth_sso_login_failures_total{provider_type="oidc",reason="invalid_assertion"} 1',
      );
    });

    it('authSsoPermissionResyncTotal counter is defined with provider type and outcome labels', async () => {
      service.authSsoPermissionResyncTotal.inc({ provider_type: 'oidc', outcome: 'revoked' });

      const metrics = await service.getMetrics();
      expect(metrics).toContain(
        'attraccess_auth_sso_permission_resync_total{provider_type="oidc",outcome="revoked"} 1',
      );
    });

    it('authSsoRefreshTokenMissingTotal counter is defined with a provider type label', async () => {
      service.authSsoRefreshTokenMissingTotal.inc({ provider_type: 'oidc' });

      const metrics = await service.getMetrics();
      expect(metrics).toContain('attraccess_auth_sso_refresh_token_missing_total{provider_type="oidc"} 1');
    });

    it('attractapFirmwareUpdatesTotal counter is defined', () => {
      expect(service.attractapFirmwareUpdatesTotal).toBeDefined();
    });

    it('mqttServersHealthy gauge is defined', () => {
      expect(service.mqttServersHealthy).toBeDefined();
    });
  });

  describe('removed duplicate metric (issue #8)', () => {
    it('does not expose a websocketConnectionsActive metric', async () => {
      const metrics = await service.getMetrics();
      expect(metrics).not.toContain('websocket_connections_active');
    });
  });

  describe('companion download metrics (ATT-614)', () => {
    it('companionDownloadsTotal counter is defined', () => {
      expect(service.companionDownloadsTotal).toBeDefined();
    });

    it('companionDownloadsTotal appears in prometheus output with platform/arch/status labels', async () => {
      service.companionDownloadsTotal.inc({ platform: 'linux', arch: 'x64', status: 'success' });
      service.companionDownloadsTotal.inc({ platform: 'linux', arch: 'x64', status: 'not_found' });

      const metrics = await service.getMetrics();
      expect(metrics).toContain('attraccess_companion_downloads_total{platform="linux",arch="x64",status="success"} 1');
      expect(metrics).toContain(
        'attraccess_companion_downloads_total{platform="linux",arch="x64",status="not_found"} 1',
      );
    });

    it('uses attraccess_ prefix (consistent with naming convention)', async () => {
      const metrics = await service.getMetrics();
      expect(metrics).toContain('attraccess_companion_downloads_total');
    });
  });
});
