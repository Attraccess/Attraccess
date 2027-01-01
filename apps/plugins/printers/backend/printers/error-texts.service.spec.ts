import { PrinterRig } from '../testing/rig.test-utils';
import { readErrorList } from '../drivers/bambu/error-list';

const answer = (language: string, text: string) => ({
  result: 0,
  data: {
    device_error: { [language]: [{ ecode: '0500400f', intro: text }] },
    device_hms: { [language]: [{ ecode: '0300010000010001', intro: '' }] },
  },
});
const DAY = 86_400_000;

describe('the texts of error numbers', () => {
  let rig: PrinterRig;
  const download = jest.fn(async (language: string) => answer(language, `${language} text`) as unknown);
  beforeEach(async () => {
    download.mockClear();
    rig = await new PrinterRig().start();
    rig.errorTexts.download = download;
  });
  afterEach(() => rig.stop());

  const addBambu = async () => {
    const { id } = await rig.addPrinter();
    await rig.store.tables.printers.update({ id }, { driver: 'bambu' });
  };

  it('are downloaded once a Bambu printer is set up, once a week', async () => {
    await rig.errorTexts.renew();
    expect(download).not.toHaveBeenCalled();
    await addBambu();
    await rig.errorTexts.renew();
    expect(download.mock.calls).toEqual([['en'], ['de']]);
    expect(rig.errorTexts.textOf('0500400F')).toEqual({ en: 'en text', de: 'de text' });
    expect(rig.errorTexts.textOf('0300010000010001')).toBeNull();
    await rig.errorTexts.renew();
    expect(download).toHaveBeenCalledTimes(2);
    rig.passes((8 * DAY) / 1000);
    await rig.errorTexts.renew();
    expect(download).toHaveBeenCalledTimes(4);
  });

  it('stay as they are while the list cannot be had, which is asked for rarely', async () => {
    await addBambu();
    await rig.errorTexts.renew();
    rig.passes((8 * DAY) / 1000);
    download.mockRejectedValue(new Error('offline'));
    await rig.errorTexts.renew();
    await rig.errorTexts.renew();
    expect(download).toHaveBeenCalledTimes(4);
    expect(rig.errorTexts.textOf('0500400F')?.de).toBe('de text');
    download.mockImplementation(async (language: string) => answer(language, `${language} text`));
  });

  it('reach the drivers, which say them for a number', async () => {
    await addBambu();
    await rig.errorTexts.renew();
    expect(rig.connections.driverContext().errorText?.('0500400F')).toEqual({ en: 'en text', de: 'de text' });
  });

  it('are known after a restart without a connection', async () => {
    await addBambu();
    await rig.errorTexts.renew();
    const restarted = new PrinterRig({ share: rig }).errorTexts;
    restarted.download = async () => Promise.reject(new Error('offline'));
    await restarted.renew();
    expect(restarted.textOf('0500400F')).toEqual({ en: 'en text', de: 'de text' });
  });

  it('are downloaded by one of several API instances', async () => {
    await addBambu();
    const other = new PrinterRig({ share: rig }).errorTexts;
    other.download = download;
    const both = () => Promise.all([rig.errorTexts.renew(), other.renew()]);
    await both();
    expect(download).toHaveBeenCalledTimes(2);
    rig.passes((8 * DAY) / 1000);
    await both();
    expect(download).toHaveBeenCalledTimes(4);
  });
});

describe('readErrorList', () => {
  it('takes plain text only and nothing of another shape', () => {
    expect(readErrorList(answer('en', 'Look  <b>here</b>\u0007'), 'en')).toEqual({ '0500400F': 'Look here' });
    expect(readErrorList(answer('en', 'x'), 'de')).toBeNull();
    for (const other of [null, [], 'x', { data: { device_error: {} } }]) expect(readErrorList(other, 'en')).toBeNull();
  });
});
