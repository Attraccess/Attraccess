import { Test, TestingModule } from '@nestjs/testing';
import type { Type } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { resolve } from 'node:path';
import { loadBuiltPlugin } from '../../scripts/built-plugin.test-utils';
import { HostModule } from './host-module.test-fixture';

it('resolves the packaged setup and change providers to the same Wago service', async () => {
  let module: TestingModule | undefined;
  try {
    // Bundled re-exports must not evaluate decorator side effects before their service token is assigned.
    const plugin = await loadBuiltPlugin(resolve(__dirname, 'plugin.ts'));
    const context = {} as PluginContext;
    const registration = plugin.register(context);
    const compiled = await Test.createTestingModule({ imports: [HostModule, registration] }).compile();
    module = compiled;
    const provider = (name: string) => {
      const token = registration.providers?.find((entry) => typeof entry === 'function' && entry.name === name);
      expect(token).toBeDefined();
      return compiled.get(token as Type<object>);
    };
    const wago = provider('WagoService');
    const changes = provider('WagoChangeService');
    const access = provider('WagoAccessService');
    const setups = provider('WagoSetupService');
    expect(Reflect.get(changes, 'wago')).toBe(wago);
    expect(Reflect.get(setups, 'wago')).toBe(wago);
    expect(Reflect.get(setups, 'access')).toBe(access);
  } finally {
    await module?.close();
  }
  // Builds the real bundle, which looks up the DTO classes of its controllers first.
}, 120_000);
