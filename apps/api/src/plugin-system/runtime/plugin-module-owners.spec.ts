import { Logger } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';

import { PluginModuleOwners } from './plugin-module-owners';

describe('PluginModuleOwners', () => {
  afterEach(() => jest.restoreAllMocks());

  it('adds an owner marker to a dynamic module and to a static module class', () => {
    class StaticModule {}
    const dynamic = PluginModuleOwners.mark('dynamic', { module: StaticModule, providers: ['kept'] });
    const fromClass = PluginModuleOwners.mark('static', StaticModule);

    expect(dynamic).toMatchObject({ module: StaticModule, providers: ['kept', { useValue: null }] });
    expect(fromClass).toMatchObject({ module: StaticModule, providers: [{ useValue: null }] });
    expect(typeof (fromClass.providers?.[0] as { provide: unknown }).provide).toBe('symbol');
  });

  it('never stops the startup when attribution itself fails', () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const marked = PluginModuleOwners.mark('broken', { module: class {} });
    const marker = (marked.providers?.[0] as { provide: symbol }).provide;
    const container = new ModulesContainer();
    // Only the plugin's root: the application root, which Nest puts second, is missing.
    container.set('plugin-root', { providers: new Map([[marker, {}]]), imports: new Set() } as never);

    expect(() => PluginModuleOwners.attribute({ get: () => container } as never)).not.toThrow();
    expect(() =>
      PluginModuleOwners.attribute({
        get: () => {
          throw new Error('no container');
        },
      } as never),
    ).not.toThrow();

    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('found by its stack trace only'));
  });
});
