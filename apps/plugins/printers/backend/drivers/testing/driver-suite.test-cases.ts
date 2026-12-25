// What the plugin relies on in every printer driver. Each brand runs this against its fake printer.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PrinterError,
  type DriverContext,
  type PrinterConnection,
  type PrinterDriver,
  type PrinterSnapshot,
} from '../contract';
import type { DriverFixture, FakePrinter } from './fake-printer';

export const testContext = (): DriverContext => ({
  logger: { debug: () => undefined, warn: () => undefined },
  timing: {
    pollActiveMs: 30,
    pollIdleMs: 50,
    retryMinMs: 30,
    retryMaxMs: 120,
    requestTimeoutMs: 5000,
    silenceMs: 600,
  },
});

export async function until(check: () => boolean, what: string, timeoutMs = 15_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

/** `jobFile` names a file of a type the driver prints. */
export function runDriverContract(driver: PrinterDriver, fixture: DriverFixture): void {
  describe(`printer driver contract: ${driver.id}`, () => {
    const extension = driver.fileExtensions[driver.fileExtensions.length - 1];
    const jobFile = `Würfel test${extension}`;
    let fake: FakePrinter;
    let connection: PrinterConnection | null = null;
    let snapshots: PrinterSnapshot[] = [];
    let directory: string;

    const snapshot = () => connection?.snapshot() as PrinterSnapshot;
    const connect = async () => {
      connection = driver.connect(fake.config, testContext(), (next) => snapshots.push(next));
      await until(() => snapshot().online && snapshot().state !== null, 'the first snapshot');
      return connection;
    };

    beforeEach(async () => {
      snapshots = [];
      fake = await fixture.start();
      directory = await mkdtemp(join(tmpdir(), 'printer-suite-'));
    });

    afterEach(async () => {
      await connection?.close();
      connection = null;
      await fake.stop();
      await rm(directory, { recursive: true, force: true });
    });

    it('describes its setup and file types', () => {
      expect(driver.id).toBe(fixture.driverId);
      expect(driver.setup.map((field) => field.key)).toContain('host');
      expect(driver.fileExtensions.length).toBeGreaterThan(0);
      for (const item of driver.fileExtensions) expect(item).toMatch(/^\.[a-z0-9.]+$/);
    });

    it('tests the connection and tells the failures apart', async () => {
      const ok = await driver.test(fake.config, testContext());
      expect(ok.result).toBe('ok');
      if (fake.serial) expect(ok.serial).toBe(fake.serial);
      const config = { ...fake.wrongConfig, pinnedCertificate: null };
      expect((await driver.test(config, testContext())).result).toBe('auth_failed');
      await fake.setOffline(true);
      expect((await driver.test(fake.config, testContext())).result).toBe('unreachable');
    });

    it('reports the printer and a print that it started itself', async () => {
      await connect();
      expect(snapshot().state).toBe('idle');
      expect(snapshot().controllable).toBe(true);
      fake.print({ fileName: jobFile, grams: 40, durationSeconds: 3600 });
      fake.progress(25);
      await until(() => snapshot().state === 'printing' && snapshot().progress === 25, 'printing at 25 %');
      expect(snapshot().job?.fileName).toBe(jobFile);
      expect(snapshot().temperatures.nozzle).not.toBeNull();
      expect(snapshot().temperatures.bed).not.toBeNull();
      fake.finish();
      await until(() => snapshot().state === 'finished', 'finished');
    });

    it('reports a failed print', async () => {
      await connect();
      fake.print({ fileName: jobFile });
      await until(() => snapshot().state === 'printing', 'printing');
      fake.fail();
      await until(() => ['failed', 'error', 'cancelled'].includes(snapshot().state ?? ''), 'a failure');
      // A serious fault blocks the machine; a print that merely failed must not. `error` is the printer itself.
      if (snapshot().state !== 'error')
        expect(snapshot().faults.filter((fault) => fault.severity === 'serious')).toEqual([]);
    });

    it('pauses, resumes and cancels', async () => {
      await connect();
      fake.print({ fileName: jobFile });
      await until(() => snapshot().state === 'printing', 'printing');
      const run = async (type: 'pause' | 'resume' | 'cancel') => {
        const { outcome } = await (connection as PrinterConnection).execute({ type });
        // Every action is declared as confirmable: a mere `sent` would reach people as "not confirmed".
        expect(outcome).toBe('confirmed');
      };
      await run('pause');
      await until(() => snapshot().state === 'paused' && fake.state() === 'paused', 'paused');
      await run('resume');
      await until(() => snapshot().state === 'printing' && fake.state() === 'printing', 'resumed');
      await run('cancel');
      await until(() => !['printing', 'paused'].includes(snapshot().state ?? ''), 'cancelled');
      expect(['printing', 'paused']).not.toContain(fake.state());
    });

    it('uploads a file, lists it, starts it and deletes it', async () => {
      await connect();
      const local = join(directory, 'upload.bin');
      await writeFile(local, `; test file\nG28\n; filament used [g] = 12.5\n`);
      const path = await (connection as PrinterConnection).uploadFile(local, jobFile);
      expect(fake.files()).toContain(jobFile);
      const listed = await (connection as PrinterConnection).listFiles();
      expect(listed.map((file) => file.name)).toContain(jobFile);
      const { outcome } = await (connection as PrinterConnection).execute({ type: 'start', path });
      // Every action is declared as confirmable: a mere `sent` would reach people as "not confirmed".
      expect(outcome).toBe('confirmed');
      await until(() => snapshot().state === 'printing' && snapshot().job?.fileName === jobFile, 'the upload printing');
      await (connection as PrinterConnection).execute({ type: 'cancel' });
      await until(() => snapshot().state !== 'printing', 'cancelled');
      await (connection as PrinterConnection).deleteFile(path);
      expect(fake.files()).not.toContain(jobFile);
    });

    it('switches the light where the printer has one', async () => {
      await connect();
      if (!snapshot().capabilities.has('light')) {
        expect((await (connection as PrinterConnection).execute({ type: 'light', on: true })).outcome).toBe('refused');
        return;
      }
      await (connection as PrinterConnection).execute({ type: 'light', on: true });
      await until(() => snapshot().light === true && fake.light() === true, 'light on');
      await (connection as PrinterConnection).execute({ type: 'light', on: false });
      await until(() => snapshot().light === false && fake.light() === false, 'light off');
    });

    it('goes offline, keeps the last values and comes back', async () => {
      await connect();
      // Already listening: nothing to do.
      await fake.setOffline(false);
      await fake.setOffline(true);
      await until(() => !snapshot().online, 'offline', 8000);
      expect((await (connection as PrinterConnection).execute({ type: 'pause' })).outcome).toMatch(
        /unreachable|refused|rejected|unconfirmed/,
      );
      await fake.setOffline(false);
      await until(() => snapshot().online, 'online again', 8000);
    });

    it('never tells a secret', async () => {
      await connect();
      fake.print({ fileName: jobFile });
      await until(() => snapshot().state === 'printing', 'printing');
      const told = JSON.stringify([...snapshots, ...snapshots.map((item) => item.diagnostics)]);
      for (const secret of Object.values(fake.config.secrets)) expect(told).not.toContain(secret);
    });

    it('throws a PrinterError when it cannot be asked and says nothing after close', async () => {
      const open = await connect();
      await fake.setOffline(true);
      await expect(open.listFiles()).rejects.toBeInstanceOf(PrinterError);
      await open.close();
      const count = snapshots.length;
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(snapshots).toHaveLength(count);
    });
  });
}
