import { Injectable } from '@nestjs/common';
import * as dns from 'dns';
import { isIP } from 'net';
import { join } from 'path';
import { firstReachable, LookupSlots, within } from '../../common/net/connection-steps';
import { resolveAppVersion } from '../../config/app.config';
import { SettingsService } from '../../settings/settings.service';
import { certificateHost } from '../../tls/certificate-host';
import {
  SITE_TEST_CHECKS,
  type ConnectionCause,
  type ReaderSiteTestCheckDto,
  type ReaderSiteTestDto,
  type SiteTestCheckName,
  type SiteTestFinding,
  type SiteTestStatus,
} from './site-test.dto';
import { askForWebSocket, attraccessAnswers, checkCertificate, type SiteTarget } from './site-test.probes';
import { readTrustedCas } from './trusted-cas';
import { PAIRING_SUBPROTOCOL } from '../security/session-framing';

export const SITE_TEST_STEP_MS = 5_000;

interface Outcome {
  status: SiteTestStatus;
  finding?: SiteTestFinding;
  cause?: ConnectionCause;
  httpStatus?: number;
}

const OK: Outcome = { status: 'ok' };
const NOT_TESTED: Outcome = { status: 'not_tested' };

/** The Application URL, when a reader could be given it at all. */
function usableUrl(applicationUrl: string | null): URL | null {
  if (!applicationUrl || !URL.canParse(applicationUrl)) return null;
  const url = new URL(applicationUrl);
  return /^https?:$/.test(url.protocol) ? url : null;
}

function isLoopback(host: string): boolean {
  return host === 'localhost' || host.endsWith('.localhost') || host === '::1' || /^127\./.test(host);
}

/** Answers of a proxy or CDN whose server does not answer; the same ones as in the firmware. */
function isServerDown(status: number): boolean {
  return (status >= 502 && status <= 504) || (status >= 520 && status <= 526);
}

/**
 * Tests the way a reader takes to this installation: name, port, certificate and WebSocket of the configured
 * Application URL. It never connects anywhere else, so it cannot be used to scan the server's network (ATT-2064).
 */
@Injectable()
export class ReaderSiteTestService {
  private running?: Promise<ReaderSiteTestDto>;
  /** A lookup outlives the step that gave up on it, so the next test must not start another one. */
  private readonly lookups = new LookupSlots(1);

  constructor(private readonly settings: SettingsService) {}

  /** Requests that arrive during a test share its result, so there is one at a time. */
  async run(): Promise<ReaderSiteTestDto> {
    this.running ??= this.test().finally(() => (this.running = undefined));
    return await this.running;
  }

  /** The file lies next to the bundle: webpack copies src/assets there. */
  protected trustedCas(): string[] {
    return readTrustedCas(join(__dirname, 'assets', 'attractap-trusted-cas.pem'));
  }

  private async test(): Promise<ReaderSiteTestDto> {
    const url = usableUrl(await this.settings.getUrl());
    const host = certificateHost(url?.href);
    const results = new Map<SiteTestCheckName, Outcome>();
    if (url && host) await this.testAddress(url, host, results);
    const outcomes = SITE_TEST_CHECKS.map((check) => ({ check, ...(results.get(check) ?? NOT_TESTED) }));
    return {
      version: resolveAppVersion(),
      applicationUrl: url?.origin ?? null,
      cause: outcomes.find(({ cause }) => cause)?.cause ?? null,
      checks: outcomes.map(({ check, status, finding = null, httpStatus = null }): ReaderSiteTestCheckDto => ({
        check,
        status,
        finding,
        httpStatus,
      })),
    };
  }

  private async testAddress(url: URL, host: string, results: Map<SiteTestCheckName, Outcome>): Promise<void> {
    const useSSL = url.protocol === 'https:';
    const port = Number(url.port) || (useSSL ? 443 : 80);

    let addresses = [host];
    if (!isIP(host)) {
      try {
        addresses = await this.lookUp(host);
      } catch {
        // The server may use another name server than the readers, so this proves nothing.
        results.set('address', { status: 'not_tested', finding: 'dns_failed' });
        return;
      }
    }
    // A reader that is told "localhost" looks for the server on itself.
    results.set('address', isLoopback(host) ? { status: 'failed', finding: 'loopback', cause: 'address' } : OK);

    let target: SiteTarget;
    try {
      const address = await within(SITE_TEST_STEP_MS, (signal) =>
        firstReachable(addresses, port, SITE_TEST_STEP_MS, signal),
      );
      target = { host, address, port, useSSL };
    } catch {
      // Many routers do not let a server reach its own public address.
      results.set('reachable', { status: 'not_tested', finding: 'no_answer' });
      return;
    }
    results.set('reachable', OK);

    const certificate: Outcome = useSSL ? await this.testCertificate(target) : { status: 'skipped' };
    results.set('certificate', certificate);
    if (certificate.cause === 'ssl-mismatch' || certificate.finding === 'tls_failed') return;
    results.set('websocket', await this.testWebSocket(target));
  }

  private async lookUp(host: string): Promise<string[]> {
    const slot = this.lookups.take();
    if (!slot) throw new Error('The lookup of an earlier test still runs');
    const found = await within(SITE_TEST_STEP_MS, () => slot.occupy(dns.promises.lookup(host, { all: true })));
    return found.map(({ address }) => address);
  }

  private async testCertificate(target: SiteTarget): Promise<Outcome> {
    const trustedCas = this.trustedCas();
    try {
      const finding = await within(SITE_TEST_STEP_MS, (signal) => checkCertificate(target, trustedCas, signal));
      return finding ? { status: 'failed', finding, cause: 'certificate' } : OK;
    } catch {
      const plain = await within(SITE_TEST_STEP_MS, (signal) =>
        askForWebSocket({ ...target, useSSL: false }, signal),
      ).catch(() => undefined);
      // A TLS port that gets plain HTTP answers 400 (nginx), so only other answers prove a plain port.
      if (plain && plain.status !== 400) return { status: 'failed', finding: 'plain_http', cause: 'ssl-mismatch' };
      return { status: 'failed', finding: 'tls_failed', cause: 'address' };
    }
  }

  private async testWebSocket(target: SiteTarget): Promise<Outcome> {
    const answer = await within(SITE_TEST_STEP_MS, (signal) => askForWebSocket(target, signal)).catch(() => undefined);
    // A port for HTTPS answers plain HTTP with 400 (nginx) or not at all.
    if (!target.useSSL && (!answer || answer.status === 400) && (await this.speaksTls(target))) {
      return { status: 'failed', finding: 'https_port', cause: 'ssl-mismatch', httpStatus: answer?.status };
    }
    if (!answer) return { status: 'not_tested', finding: 'no_answer' };
    if (answer.status === 101) {
      if (answer.protocol === PAIRING_SUBPROTOCOL) return { status: 'ok', httpStatus: 101 };
      return { status: 'failed', finding: 'no_subprotocol', cause: 'session-failed', httpStatus: 101 };
    }
    const failed = (finding: SiteTestFinding, cause: ConnectionCause): Outcome => ({
      status: 'failed',
      finding,
      cause,
      httpStatus: answer.status,
    });
    if (answer.redirectsToHttps && !target.useSSL) return failed('redirect_to_https', 'ssl-mismatch');
    if (isServerDown(answer.status)) return failed('server_down', 'server-down');
    const attraccess = await within(SITE_TEST_STEP_MS, (signal) => attraccessAnswers(target, signal)).catch(
      () => false,
    );
    return attraccess ? failed('not_forwarded', 'proxy-websocket') : failed('other_server', 'address');
  }

  private async speaksTls(target: SiteTarget): Promise<boolean> {
    return await within(SITE_TEST_STEP_MS, (signal) => checkCertificate(target, [], signal)).then(
      () => true,
      () => false,
    );
  }
}
