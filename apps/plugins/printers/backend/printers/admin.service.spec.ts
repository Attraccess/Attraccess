import { actor, PrinterRig } from '../testing/rig.test-utils';

describe('adding and changing printers', () => {
  let rig: PrinterRig;
  beforeEach(async () => {
    rig = await new PrinterRig().start();
  });
  afterEach(() => rig.stop());

  const add = (host: string, extra: Record<string, unknown> = {}) =>
    rig.admin.add(actor(1), { driver: 'moonraker', host, apiKey: 'top-secret', ...extra });

  it('stores secrets only encrypted and never answers or logs them', async () => {
    const printer = await add('a.local');
    expect(printer.secrets).not.toContain('top-secret');
    expect(rig.store.configOf(printer).secrets).toEqual({ apiKey: 'top-secret' });
    expect(JSON.stringify(rig.audit.record.mock.calls)).not.toContain('top-secret');
  });

  it.each(['auth_failed', 'unreachable', 'wrong_device'] as const)(
    'adds nothing when the test says %s',
    async (result) => {
      rig.brand.tests.set('a.local', { result });
      await expect(add('a.local')).rejects.toMatchObject({ code: 'connection', test: { result } });
      expect(await rig.store.list()).toEqual([]);
    },
  );

  it('adds a printer that only reports its status', async () => {
    rig.brand.tests.set('a.local', { result: 'status_only' });
    await expect(add('a.local')).resolves.toMatchObject({ host: 'a.local' });
  });

  it('does not add the same printer twice, by address or by serial number', async () => {
    rig.brand.tests.set('a.local', { serial: 'S1' });
    rig.brand.tests.set('b.local', { serial: 'S1' });
    await add('a.local');
    await expect(add('a.local')).rejects.toMatchObject({ code: 'duplicate' });
    await expect(add('b.local')).rejects.toMatchObject({ code: 'duplicate' });
  });

  it('never sends stored secrets to another address, and keeps the printer on a new address', async () => {
    rig.brand.tests.set('a.local', { serial: 'S1' });
    rig.brand.tests.set('moved.local', { serial: 'S1' });
    const printer = await add('a.local');
    await rig.admin.test({ host: 'moved.local' }, printer.id);
    expect(rig.brand.tested.at(-1)?.secrets).toEqual({});
    await rig.admin.test({}, printer.id);
    expect(rig.brand.tested.at(-1)?.secrets).toEqual({ apiKey: 'top-secret' });
    const moved = await rig.admin.update(actor(1), printer.id, { host: 'moved.local' });
    expect(moved.id).toBe(printer.id);
    expect(rig.store.configOf(moved).secrets).toEqual({});
  });

  it('never sends stored secrets to another port either', async () => {
    const printer = await add('a.local');
    await rig.admin.test({ port: 8080 }, printer.id);
    expect(rig.brand.tested.at(-1)?.secrets).toEqual({});
    await rig.admin.test({ port: null }, printer.id);
    expect(rig.brand.tested.at(-1)?.secrets).toEqual({ apiKey: 'top-secret' });
  });

  it('stores a secret as it was typed', async () => {
    const printer = await add('a.local', { apiKey: ' with spaces ' });
    expect(rig.store.configOf(printer).secrets).toEqual({ apiKey: ' with spaces ' });
    // Blank keeps the stored one.
    const changed = await rig.admin.update(actor(1), printer.id, { apiKey: '  ' });
    expect(rig.store.configOf(changed).secrets).toEqual({ apiKey: ' with spaces ' });
  });

  it('finds printers on the network that were not added yet', async () => {
    rig.brand.tests.set('a.local', { serial: 'S1' });
    await add('a.local');
    await add('B.local');
    const found = (host: string, serial: string | null, port: number | null = null) => ({
      driver: 'moonraker' as const,
      name: host,
      host,
      port,
      serial,
      model: null,
    });
    const other = found('b.local', null, 7126);
    const fresh = found('c.local', null);
    (rig.brand.driver as { discover?: unknown }).discover = async () => [
      found('new-address.local', 'S1'),
      found('b.local', null),
      found('b.local', null, 7125),
      other,
      fresh,
    ];
    expect(await rig.admin.discover()).toEqual([other, fresh]);
    // The usual port written out is the same address.
    await expect(add('b.local', { port: 7125 })).rejects.toMatchObject({ code: 'duplicate' });
  });

  it('refuses an address that belongs to another printer', async () => {
    rig.brand.tests.set('a.local', { serial: 'S1' });
    rig.brand.tests.set('b.local', { serial: 'S2' });
    const printer = await add('a.local');
    await expect(rig.admin.update(actor(1), printer.id, { host: 'b.local' })).rejects.toMatchObject({
      code: 'invalid',
    });
  });

  it.each(['http://a.local', 'a.local/path', 'user@a.local', '127.0.0.1:15000', '[::1]:80', 'a.local:80', ''])(
    'refuses the address %p in both languages',
    async (host) => {
      await expect(add(host)).rejects.toMatchObject({
        code: 'invalid',
        text: { de: 'Geben Sie einen Hostnamen oder eine IP-Adresse ein.' },
      });
    },
  );

  it.each(['::1', '[fe80::1]', '192.168.1.5'])('takes the address %p', async (host) => {
    await expect(add(host)).resolves.toMatchObject({ host: host.replace(/[[\]]/g, '') });
  });

  it('audits taking a printer off its machine as that, naming the machine', async () => {
    const printer = await add('a.local');
    await rig.admin.settings(actor(1), printer.id, { resourceId: 1 });
    await rig.admin.settings(actor(1), printer.id, { resourceId: null });
    expect(rig.audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: 'printers.unassigned', details: expect.objectContaining({ resourceId: 1 }) }),
    );
  });

  it('links one printer to one machine and lets the machine go when the printer goes', async () => {
    const [a, b] = [await add('a.local'), await add('b.local')];
    await rig.admin.settings(actor(1), a.id, { resourceId: 1 });
    await expect(rig.admin.settings(actor(1), b.id, { resourceId: 1 })).rejects.toMatchObject({ code: 'assigned' });
    await expect(rig.admin.settings(actor(1), b.id, { resourceId: 99 })).rejects.toMatchObject({
      code: 'resource_missing',
    });
    await rig.admin.remove(actor(1), a.id);
    await rig.admin.settings(actor(1), b.id, { resourceId: 1 });
  });

  it('finds only printers that are not added yet', async () => {
    rig.brand.driver.discover = async () =>
      ['a.local', 'new.local'].map((host) => ({
        driver: 'moonraker',
        name: host,
        host,
        port: null,
        serial: null,
        model: null,
      }));
    await add('a.local');
    expect((await rig.admin.discover()).map((found) => found.host)).toEqual(['new.local']);
    delete rig.brand.driver.discover;
  });
});
