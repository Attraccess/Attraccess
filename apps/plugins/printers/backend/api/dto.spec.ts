import { BadRequestException, ValidationPipe, type Type } from '@nestjs/common';
import {
  AuthorizePollDto,
  AuthorizeStartDto,
  PluginSettingsDto,
  PrinterCommandDto,
  PrinterInputDto,
  PrinterSettingsDto,
  StartPrintDto,
  TestPrinterDto,
} from './dto';

// Without implicit conversion: the built bundle carries no property types, so the host's pipe converts nothing.
const pipe = new ValidationPipe({ whitelist: true, transform: true });
const check = (metatype: Type<object>, value: unknown) => pipe.transform(value, { type: 'body', metatype });

const start = { fileId: 3, bedConfirmed: true };
const authorize = { driver: 'octoprint', host: 'octopi.local' };

describe('request bodies', () => {
  it.each<[string, Type<object>, unknown]>([
    ['a numeric brand', PrinterInputDto, { driver: 1 }],
    ['a null name', PrinterInputDto, { name: null }],
    ['an overlong name', PrinterInputDto, { name: 'x'.repeat(256) }],
    ['a list as host', PrinterInputDto, { host: ['a'] }],
    ['a port as text', PrinterInputDto, { port: '80' }],
    ['half a port', PrinterInputDto, { port: 80.5 }],
    ['a numeric access code', PrinterInputDto, { accessCode: 12345678 }],
    ['a null password', PrinterInputDto, { password: null }],
    ['an overlong API key', PrinterInputDto, { apiKey: 'x'.repeat(501) }],
    ['a numeric certificate', PrinterInputDto, { certificate: 1 }],
    ['a printer id as text', TestPrinterDto, { printerId: '1' }],
    ['printer 0', TestPrinterDto, { printerId: 0 }],
    ['a test with a numeric brand', TestPrinterDto, { driver: 1 }],
    ['a confirmation without a host', AuthorizeStartDto, { driver: 'octoprint' }],
    ['a confirmation without a brand', AuthorizeStartDto, { host: 'a' }],
    ['polling without a token', AuthorizePollDto, authorize],
    ['half a day', PluginSettingsDto, { retentionDays: 1.5 }],
    ['days as text', PluginSettingsDto, { retentionDays: '30' }],
    ['no upload limit', PluginSettingsDto, { maxUploadMb: null }],
    ['a machine as text', PrinterSettingsDto, { resourceId: '1' }],
    ['a machine beyond the database', PrinterSettingsDto, { resourceId: 2 ** 31 }],
    ['a switch as text', PrinterSettingsDto, { membersControl: 'false' }],
    ['a null switch', PrinterSettingsDto, { blockOnError: null }],
    ['an unknown reaction', PrinterSettingsDto, { noSessionAction: 'explode' }],
    ['an unknown command', PrinterCommandDto, { action: 'home' }],
    ['a missing command', PrinterCommandDto, undefined],
    ['light as text', PrinterCommandDto, { action: 'light', on: 'false' }],
    ['a start without a file', StartPrintDto, { bedConfirmed: true }],
    ['a start without a look at the bed', StartPrintDto, { fileId: 3 }],
    ['a bed confirmed as text', StartPrintDto, { ...start, bedConfirmed: 'true' }],
    ['plate 0', StartPrintDto, { ...start, plate: 0 }],
    ['a mapping that is no list', StartPrintDto, { ...start, materialMapping: 1 }],
    ['a mapping with text', StartPrintDto, { ...start, materialMapping: ['1'] }],
    ['a mapping with a slot below -1', StartPrintDto, { ...start, materialMapping: [-2] }],
    ['a mapping without end', StartPrintDto, { ...start, materialMapping: Array(65).fill(0) }],
  ])('refuses %s', async (_name, metatype, value) => {
    await expect(check(metatype, value)).rejects.toThrow(BadRequestException);
  });

  it.each<[string, Type<object>, object]>([
    ['an address without a port', PrinterInputDto, { driver: 'bambu', host: '192.0.2.7', port: null }],
    ['no certificate', PrinterInputDto, { certificate: null }],
    ['a test of a stored printer', TestPrinterDto, { printerId: 4, host: 'a', password: ' x ' }],
    ['a confirmation', AuthorizeStartDto, { ...authorize, port: null }],
    ['polling', AuthorizePollDto, { ...authorize, port: 5000, token: 't' }],
    ['history that is kept', PluginSettingsDto, { retentionDays: null }],
    ['a printer without a machine', PrinterSettingsDto, { resourceId: null }],
    ['settings', PrinterSettingsDto, { membersCamera: false, noSessionAction: 'pause' }],
    ['a command', PrinterCommandDto, { action: 'pause' }],
    ['the light', PrinterCommandDto, { action: 'light', on: false }],
    ['a start', StartPrintDto, start],
    ['a start with slots', StartPrintDto, { ...start, plate: 2, materialMapping: [-1, 0, 254] }],
  ])('passes on %s unchanged', async (_name, metatype, value) => {
    await expect(check(metatype, value)).resolves.toEqual(value);
  });

  it('tells null from left out, keeps passwords as typed and drops unknown fields', async () => {
    const passed = (await check(PrinterInputDto, { port: null, password: ' secret ', extra: 1 })) as PrinterInputDto;
    expect(passed.port).toBeNull();
    expect(passed.certificate).toBeUndefined();
    expect(passed.password).toBe(' secret ');
    expect(passed).not.toHaveProperty('extra');
    await expect(check(PrinterSettingsDto, undefined)).resolves.toEqual({});
  });
});
