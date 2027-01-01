import { addressesOf, findWagoControllers, searchRange } from './discovery';

const card = (address: string, cidr: string) =>
  ({ address, cidr, family: 'IPv4', internal: false, netmask: '', mac: '' }) as never;

describe('where the setup looks for controllers', () => {
  it('lists the hosts of a network, never more than a /22', () => {
    expect(addressesOf('10.1.2.3', 30)).toEqual(['10.1.2.1', '10.1.2.2']);
    expect(addressesOf('10.1.2.3', 32)).toEqual(['10.1.2.3']);
    expect(addressesOf('10.1.2.3', 8)).toHaveLength(1022);
  });

  it('uses a private range the person entered and ignores a public one', async () => {
    await expect(searchRange({ hosts: [], range: ' 192.168.5.9/30 ', interfaces: {} })).resolves.toEqual({
      addresses: ['192.168.5.9', '192.168.5.10'],
      unknown: false,
    });
    await expect(searchRange({ hosts: [], range: '8.8.8.0/24', interfaces: {}, contained: false })).resolves.toEqual({
      addresses: [],
      unknown: true,
    });
  });

  it("searches the server's private networks without its own address", async () => {
    const result = await searchRange({
      hosts: [null, 'not a host', '8.8.8.8'],
      interfaces: { eth0: [card('192.168.1.2', '192.168.1.2/29')], public: [card('8.8.4.4', '8.8.4.4/24')] },
      contained: false,
    });
    expect(result.unknown).toBe(false);
    expect(result.addresses).toEqual(['192.168.1.1', '192.168.1.3', '192.168.1.4', '192.168.1.5', '192.168.1.6']);
  });

  it('guesses the network of a named private host, and otherwise asks inside a container', async () => {
    const interfaces = { eth0: [card('172.17.0.2', '172.17.0.2/30')] };
    const guessed = await searchRange({ hosts: ['10.9.8.7'], interfaces, contained: true });
    expect(guessed.unknown).toBe(false);
    expect(guessed.addresses).toContain('10.9.8.200');
    await expect(searchRange({ hosts: [undefined], interfaces, contained: true })).resolves.toMatchObject({
      unknown: true,
    });
  });

  it('returns what was recognised as a controller, in address order', async () => {
    const probe = jest.fn(async (address: string) => address !== '10.0.0.5');
    await expect(findWagoControllers(['10.0.0.20', '10.0.0.5', '10.0.0.3'], probe)).resolves.toEqual([
      '10.0.0.3',
      '10.0.0.20',
    ]);
    expect(probe).toHaveBeenCalledTimes(3);
  });
});
