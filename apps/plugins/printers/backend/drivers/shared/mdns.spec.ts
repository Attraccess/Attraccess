import { buildQuery, parseReply } from './mdns';

const name = (value: string) =>
  Buffer.concat([
    ...value.split('.').map((label) => Buffer.concat([Buffer.from([label.length]), Buffer.from(label)])),
    Buffer.from([0]),
  ]);

function record(owner: Buffer, type: number, data: Buffer): Buffer {
  const head = Buffer.alloc(10);
  head.writeUInt16BE(type, 0);
  head.writeUInt16BE(1, 2);
  head.writeUInt16BE(data.length, 8);
  return Buffer.concat([owner, head, data]);
}

describe('mDNS replies', () => {
  const service = '_moonraker._tcp.local';
  const header = Buffer.from([0, 0, 0x84, 0, 0, 1, 0, 1, 0, 0, 0, 1]);
  const question = Buffer.concat([name(service), Buffer.from([0, 12, 0, 1])]);
  // The A record names its host once and the PTR record points at the question.
  const reply = Buffer.concat([
    header,
    question,
    record(Buffer.from([0xc0, 12]), 12, name('voron')),
    record(name('voron.local'), 1, Buffer.from([192, 168, 1, 7])),
  ]);

  it('takes the addresses of those who mention the service', () => {
    expect(parseReply(reply, service)).toEqual([{ address: '192.168.1.7', name: 'voron' }]);
  });

  it('gives nothing for other services, short or broken packets', () => {
    expect(parseReply(reply, '_octoprint._tcp.local')).toEqual([]);
    expect(parseReply(Buffer.alloc(3), service)).toEqual([]);
    expect(parseReply(reply.subarray(0, reply.length - 12), service)).toEqual([]);
    expect(parseReply(Buffer.concat([header, question, Buffer.from([0xc0, 12, 0])]), service)).toEqual([]);
  });

  it('asks for the service with a unicast reply', () => {
    const query = buildQuery(service);
    expect(query.readUInt16BE(4)).toBe(1);
    expect(query.subarray(12, -4)).toEqual(name(service));
    expect(query.readUInt16BE(query.length - 2)).toBe(0x8001);
  });
});
