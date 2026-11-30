import { publishingPluginNames } from './scada-active-plugins';

describe('publishingPluginNames', () => {
  const publishing = (name: string) => ({ name, permissions: ['PUBLISH_SCADA_DATA'] });

  it('keeps a loaded plugin that holds the permission', () => {
    expect(publishingPluginNames([publishing('wago')], new Set())).toEqual(new Set(['wago']));
  });

  it('drops a plugin that lost the permission, was never granted it or is license blocked', () => {
    const loaded = [{ name: 'downgraded', permissions: ['ACCESS_HOOKS'] }, { name: 'bare' }, publishing('blocked')];

    expect(publishingPluginNames(loaded, new Set(['blocked']))).toEqual(new Set());
  });
});
