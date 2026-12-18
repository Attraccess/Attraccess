import { PluginPermission, PluginPermissionError, type PluginContext } from '@attraccess/plugins-backend-sdk';
import { collectReaderUiContributions } from './reader-ui-load';

const ctx = {} as PluginContext;
const provider = { getSlotContributions: () => [] };
const hook = () => ({ decision: 'allow' as const });

describe('collectReaderUiContributions', () => {
  it('returns null when nothing is contributed', () => {
    expect(collectReaderUiContributions('p', [], { register: jest.fn() }, ctx)).toBeNull();
  });

  it('rejects a readerUi provider without READER_UI', () => {
    expect(() => collectReaderUiContributions('p', [], { readerUi: provider }, ctx)).toThrow(PluginPermissionError);
  });

  it.each(['preStartHook', 'sessionEndHook', 'startBlockedQuery', 'startCapacityHook'] as const)(
    'rejects %s without ACCESS_HOOKS',
    (field) => {
      expect(() => collectReaderUiContributions('p', [PluginPermission.READER_UI], { [field]: hook }, ctx)).toThrow(
        PluginPermissionError,
      );
    },
  );

  it('accepts startCapacityHook with ACCESS_HOOKS alone: it reads storage with the scope it is handed', () => {
    const out = collectReaderUiContributions(
      'p',
      [PluginPermission.ACCESS_HOOKS],
      { startCapacityHook: () => ({ heldSlots: 0 }) },
      ctx,
    );
    expect(out?.startCapacityHook).toBeDefined();
  });

  it('collects provider factories and hooks when permitted', () => {
    const out = collectReaderUiContributions(
      'p',
      [PluginPermission.READER_UI, PluginPermission.ACCESS_HOOKS],
      {
        readerUi: () => provider,
        preStartHook: hook,
        sessionEndHook: () => ({ decision: 'none' }),
        startBlockedQuery: () => null,
      },
      ctx,
    );
    expect(out?.readerUi).toBe(provider);
    expect(out?.preStartHook).toBe(hook);
    expect(out?.sessionEndHook).toBeDefined();
    expect(out?.startBlockedQuery).toBeDefined();
  });

  it('loads a plugin of an older SDK that still declares the removed getTimeZone hook, and ignores it', () => {
    const legacy = { ...provider, getTimeZone: () => 'Asia/Tokyo' };
    const out = collectReaderUiContributions('p', [PluginPermission.READER_UI], { readerUi: legacy as never }, ctx);
    expect(out?.readerUi).toBe(legacy);
    expect(() =>
      collectReaderUiContributions(
        'p',
        [PluginPermission.READER_UI],
        { readerUi: { ...provider, getTimeZone: 'not a function' } as never },
        ctx,
      ),
    ).not.toThrow();
  });

  it('counts a start-blocked query alone as a contribution', () => {
    const out = collectReaderUiContributions(
      'p',
      [PluginPermission.ACCESS_HOOKS],
      { startBlockedQuery: () => null },
      ctx,
    );
    expect(out?.startBlockedQuery).toBeDefined();
  });

  it('counts a start capacity hook alone as a contribution', () => {
    const out = collectReaderUiContributions(
      'p',
      [PluginPermission.ACCESS_HOOKS, PluginPermission.PLUGIN_STORAGE],
      { startCapacityHook: () => ({ heldSlots: 0 }) },
      ctx,
    );
    expect(out?.startCapacityHook).toBeDefined();
  });
});
