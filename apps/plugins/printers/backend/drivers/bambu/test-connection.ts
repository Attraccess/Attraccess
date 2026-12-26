// Connects once: certificate, access code, whether this serial number answers, whether it can be controlled.
import { type DriverContext, PrinterError, type TestResult } from '../contract';
import { asObject } from '../shared/values';
import { getVersion, pushAll } from './commands';
import type { BambuConfig } from './config';
import { modelOfSerial } from './models';
import { openMqttSession } from './mqtt-session';
import { type Report, signatureRequired } from './report';
import { CertificateChangedError } from './tls';

export async function testBambu(config: BambuConfig, context: DriverContext): Promise<TestResult> {
  const { requestTimeoutMs } = context.timing;
  const result = (code: TestResult['result'], certificate: string | null): TestResult => ({
    result: code,
    serial: code === 'ok' || code === 'status_only' ? config.serial : null,
    name: null,
    model: modelOfSerial(config.serial).name || null,
    certificate,
  });

  let finish: (print: Report | null) => void = () => undefined;
  let heard = false;
  const status = new Promise<Report | null>((resolve) => (finish = resolve));
  let session;
  try {
    session = await openMqttSession(config, { expected: config.pinnedCertificate }, requestTimeoutMs, {
      report: (payload) => {
        heard = true;
        const print = asObject(payload['print']);
        if (print?.['gcode_state']) finish(print);
      },
      closed: () => finish(null),
    });
  } catch (error) {
    // Another certificate than the pinned one: shown so that an administrator can confirm it.
    if (error instanceof CertificateChangedError) return result('auth_failed', error.fingerprint);
    const auth = error instanceof PrinterError && error.code === 'auth_failed';
    return result(auth ? 'auth_failed' : 'unreachable', null);
  }
  const timer = setTimeout(() => finish(null), requestTimeoutMs);
  try {
    await session.publish(getVersion());
    await session.publish(pushAll());
    const print = await status;
    if (!print && !heard) return result('wrong_device', session.fingerprint);
    return result(print && signatureRequired(print) ? 'status_only' : 'ok', session.fingerprint);
  } catch {
    return result('wrong_device', session.fingerprint);
  } finally {
    clearTimeout(timer);
    session.close();
  }
}
