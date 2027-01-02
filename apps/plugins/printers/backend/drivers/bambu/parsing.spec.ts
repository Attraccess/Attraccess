import { createSocket } from 'node:dgram';
import { cameraFrame, cameraLogin, readFrame } from './camera';
import { hmsFault, printFault } from './faults';
import { materials } from './filament';
import { mergeReport, printState, signatureRequired } from './report';
import { discoverBambu, parseSsdp } from './ssdp';

const announcement = Buffer.from(
  [
    'NOTIFY * HTTP/1.1',
    'HOST: 239.255.255.250:1990',
    'Location: 192.168.1.20',
    'NT: urn:bambulab-com:device:3dprinter:1',
    'USN: 030FAKE0000001',
    'DevModel.bambu.com: N1',
    'DevName.bambu.com: Workshop mini',
    '',
    '',
  ].join('\r\n'),
);

describe('bambu parsing', () => {
  it('reads an SSDP announcement', async () => {
    expect(parseSsdp(announcement, '10.0.0.1')).toEqual({
      driver: 'bambu',
      name: 'Workshop mini',
      host: '192.168.1.20',
      port: null,
      serial: '030FAKE0000001',
      model: 'A1 mini',
    });
    expect(parseSsdp(Buffer.from('NOTIFY * HTTP/1.1\r\nNT: upnp:rootdevice\r\n'), '10.0.0.1')).toBeNull();
  });

  it('collects announcements on the port', async () => {
    const port = 20_000 + (process.pid % 20_000);
    const found = discoverBambu(300, port);
    const sender = createSocket('udp4');
    const send = setInterval(() => sender.send(announcement, port, '127.0.0.1'), 50);
    // A real printer in the network of this computer may answer too.
    expect((await found).map((printer) => printer.serial)).toContain('030FAKE0000001');
    clearInterval(send);
    sender.close();
  });

  it('numbers HMS messages and print errors as the wiki does', () => {
    expect(hmsFault(0x0300_0100, 0x0001_0001)).toEqual({
      code: 'HMS_0300-0100-0001-0001',
      severity: 'serious',
      text: { en: 'Printer message 0300-0100-0001-0001', de: 'Meldung des Druckers 0300-0100-0001-0001' },
      url: {
        en: 'https://wiki.bambulab.com/en/hms/home',
        de: 'https://wiki.bambulab.com/de/hms/home',
      },
    });
    expect(hmsFault(0x0c00_0300, 0x0003_000b).severity).toBe('warning');
    expect(printFault(0x07008011).code).toBe('0700-8011');
  });

  it('tells a cancelled print from a failed one', () => {
    const failed = (extra: object) => printState({ gcode_state: 'FAILED', ...extra }, null);
    expect(failed({ print_error: 0 })).toBe('cancelled');
    expect(failed({ print_error: 50348044 })).toBe('cancelled');
    expect(failed({ print_error: 0x07008011 })).toBe('failed');
    // A reminder to clean the rods stands for weeks and did not end the print.
    expect(failed({ print_error: 0, hms: [{ attr: 0x0300_0100, code: 0x0003_0001 }] })).toBe('cancelled');
    expect(failed({ print_error: 0, hms: [{ attr: 0x0300_0100, code: 0x0001_0001 }] })).toBe('failed');
    expect(printState({ gcode_state: 'RUNNING', stg_cur: 1, layer_num: 0 }, null)).toBe('preparing');
  });

  it('merges deltas without losing falsy values or array entries', () => {
    const state = mergeReport({ mc_percent: 50, hms: [{ attr: 1 }], a: { b: 1, c: 2 } }, { mc_percent: 0, hms: [] });
    expect(mergeReport(state, { a: { b: 0 } })).toEqual({ mc_percent: 0, hms: [], a: { b: 0, c: 2 } });
    expect(signatureRequired({})).toBeNull();
  });

  it('stops growing when a printer sends ever new fields', () => {
    let state = {};
    for (let index = 0; index < 1200; index++) state = mergeReport(state, { [`field${index}`]: index });
    expect(Object.keys(state)).toHaveLength(1000);
    expect(mergeReport(state, { field3: 'new' })).toMatchObject({ field3: 'new' });
  });

  it('reads an AMS HT, whose number is beyond the bit fields', () => {
    const ams = {
      ams_exist_bits: '1',
      tray_exist_bits: '1',
      ams: [
        { id: '0', tray: [{ id: '0', tray_type: 'PLA', tray_color: 'FF0000FF' }] },
        { id: '128', tray: [{ id: '0', tray_type: 'PA', tray_color: '00FF00FF' }] },
      ],
    };
    expect(materials({ ams }).map(({ slot, type, loaded }) => [slot, type, loaded])).toEqual([
      [0, 'PLA', true],
      [128, 'PA', true],
    ]);
  });

  it('frames the camera stream', () => {
    const login = cameraLogin('12345678');
    expect(login).toHaveLength(80);
    expect([login.readUInt32LE(0), login.readUInt32LE(4)]).toEqual([0x40, 0x3000]);
    expect(login.toString('ascii', 16, 20)).toBe('bblp');
    expect(login.toString('ascii', 48, 56)).toBe('12345678');
    const frame = cameraFrame(Buffer.from([1, 2, 3]));
    expect(readFrame(frame.subarray(0, 8))).toBe('more');
    expect(readFrame(frame.subarray(0, 17))).toBe('more');
    expect(readFrame(frame)).toEqual(Buffer.from([1, 2, 3]));
    expect(readFrame(Buffer.alloc(16, 0xff))).toBeNull();
  });
});
