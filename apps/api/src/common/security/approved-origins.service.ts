import { Injectable, Logger } from '@nestjs/common';
import type { Request } from 'express';
import { serverSettings } from '../../settings/server-settings';
import { SettingsService } from '../../settings/settings.service';
import { originOfUrl } from './trusted-origins';

const SETTINGS_RETRY_MS = 5_000;

type RequestAddress = Pick<Request, 'protocol' | 'host'>;

/** Decides which websites may use a browser session with this API. */
@Injectable()
export class ApprovedOriginsService {
  private readonly logger = new Logger(ApprovedOriginsService.name);
  private settingsRetryAt = 0;
  private setupFinished = false;

  constructor(private readonly settings: SettingsService) {}

  /**
   * The origin this request was addressed to. Express 5's `host` keeps the port and reads
   * X-Forwarded-Host (like `protocol` reads X-Forwarded-Proto) only when a trusted proxy sent it.
   */
  servedOrigin(request: RequestAddress): string | null {
    return request.host ? originOfUrl(`${request.protocol}://${request.host}`) : null;
  }

  async isApproved(origin: string | undefined, request?: RequestAddress): Promise<boolean> {
    if (!origin || origin === 'null') return false;
    const { frontendUrl, trustedOrigins } = serverSettings();
    if (trustedOrigins.includes(origin) || originOfUrl(frontendUrl) === origin) return true;
    if (request && this.servedOrigin(request) === origin) return true;
    return (await this.settingsOrigins()).includes(origin);
  }

  /**
   * The first-time setup behind an HTTPS proxy: the proxy is not trusted yet, so the server only sees http and would
   * refuse its own page. While no user exists there is no sign-in to protect, so the same host with either scheme
   * counts as this server. It ends for good with the first user.
   */
  async isSetupPage(origin: string, request: RequestAddress): Promise<boolean> {
    if (this.setupFinished || !request.host) return false;
    if (![`http://${request.host}`, `https://${request.host}`].map(originOfUrl).includes(origin)) return false;
    const available = await this.settings.isFirstTimeSetupAvailable();
    this.setupFinished = !available;
    return available;
  }

  /**
   * The settings store caches these values and refreshes them when they are saved. It does not
   * cache errors, so a failed read backs off briefly instead of hitting the database on every request.
   */
  private async settingsOrigins(): Promise<string[]> {
    if (Date.now() < this.settingsRetryAt) return [];
    try {
      const [url, publicUrl] = await Promise.all([this.settings.getUrl(), this.settings.getPublicInternetUrl()]);
      return [originOfUrl(url), originOfUrl(publicUrl)].filter((origin): origin is string => Boolean(origin));
    } catch (error) {
      // Fail closed for settings-derived origins; the approved websites and the served origin still apply.
      this.settingsRetryAt = Date.now() + SETTINGS_RETRY_MS;
      this.logger.error('Could not read the application URLs from Settings', error as Error);
      return [];
    }
  }
}
